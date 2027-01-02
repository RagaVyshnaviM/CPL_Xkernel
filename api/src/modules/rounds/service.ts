import { RoundCode, roundNames, type RoundsOverview, type RoundStatus, type State } from '@cpl/shared';
import { audit } from '../../db/audit.ts';
import { pool } from '../../db/pool.ts';
import type { Tx } from '../../db/tx.ts';
import { HttpError } from '../../errors.ts';
import { notify } from '../../realtime/io.ts';

export interface Check {
  label: string;
  level: 'ok' | 'warning' | 'blocked';
}

export interface RoundHooks {
  check(tx: Tx): Promise<Check[]>;
  onStart?(tx: Tx): Promise<void>;
  onClose(tx: Tx): Promise<void>; // runs inside the transaction that closes the round
}

const hooks = new Map<RoundCode, RoundHooks>();

// Without a settlement a close cannot be undone, so the real event must never do that.
const ownerRequired = () => process.env.NODE_ENV === 'production';
// Work that arrived in time may still be on its way to the database when the clock hits zero.
const CLOSE_GRACE_MS = 3000;

/** Each round's owner plugs in its own checks and settlement. */
export function registerRound(code: RoundCode, round: RoundHooks): void {
  if (hooks.has(code)) throw new Error(`${code} is already registered`);
  hooks.set(code, round);
}

// One lock for the whole round clock. Actions share it; start, pause, resume, close and extra
// time take it alone. Postgres queues it fairly, so a pause is not starved by a stream of actions.
const LOCK = `hashtext('cpl.rounds')`;

export async function lockRounds(tx: Tx): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(${LOCK})`);
}

/** A member's extra seconds. In the finale the largest grant in the team covers everyone. */
async function extraSeconds(db: Tx | typeof pool, round: RoundCode, memberId: string): Promise<number> {
  const { rows } = await db.query<{ seconds: number }>(
    `select coalesce(max(e.seconds), 0)::int as seconds
       from extra_time e join team_members m on m.id = e.member_id
      where e.round_code = $1
        and (m.id = $2 or ($1 = 'finale' and m.team_id = (select team_id from team_members where id = $2)))`,
    [round, memberId],
  );
  return rows[0]!.seconds;
}

/**
 * Refuses unless the round is running and this member still has time. Holds the round steady
 * until the transaction ends. `receivedAt` is when the request arrived (performance.now()),
 * so work sent in time still counts if the server was slow to get to it.
 */
export async function assertCanAct(tx: Tx, round: RoundCode, memberId: string, receivedAt?: number): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock_shared(${LOCK})`);
  const extra = await extraSeconds(tx, round, memberId);
  const waited = receivedAt === undefined ? 0 : (performance.now() - receivedAt) / 1000;
  // clock_timestamp(), because `waited` already includes any time spent waiting for the lock.
  const { rows } = await tx.query<{ status: RoundStatus; in_time: boolean | null; member: boolean }>(
    `select status,
            clock_timestamp() - make_interval(secs => $2) <= ends_at + make_interval(secs => $3) as in_time,
            exists (select 1 from team_members where id = $4) as member
       from rounds where code = $1`,
    [round, waited, extra, memberId],
  );
  if (!rows[0]!.member) throw new HttpError(403, 'forbidden', 'Only team members can do this');
  if (rows[0]!.status !== 'running') {
    throw new HttpError(409, 'round_not_running', `${roundNames[round]} is not running`);
  }
  if (!rows[0]!.in_time) throw new HttpError(409, 'time_up', 'Your time is up');
}

interface Round {
  code: RoundCode;
  position: number;
  status: RoundStatus;
  left_ms: number; // without extra time; negative once past the end
}

// clock_timestamp(), not now(): these may have waited for the lock since the transaction began.
const ROUND = `select code, position, status,
  (case status
    when 'running' then extract(epoch from ends_at - clock_timestamp()) * 1000
    when 'paused'  then remaining_ms
    when 'pending' then duration_seconds * 1000
    else 0
  end)::float8 as left_ms
  from rounds`;

export async function getState(memberId: string | undefined): Promise<State> {
  // The running or paused round, else the next one to start, else the last one closed.
  const { rows } = await pool.query<Round>(
    `${ROUND} order by status in ('running', 'paused') desc, status = 'pending' desc,
       case when status = 'closed' then -position else position end limit 1`,
  );
  const round = rows[0]!;
  const active = round.status === 'running' || round.status === 'paused';
  const extra = active && memberId ? await extraSeconds(pool, round.code, memberId) : 0;
  return {
    serverTime: new Date().toISOString(),
    round: {
      code: round.code,
      status: round.status,
      timeLeftMs: Math.max(0, Math.round(round.left_ms + extra * 1000)),
    },
  };
}

async function find(tx: Tx, code: RoundCode): Promise<Round> {
  const { rows } = await tx.query<Round>(`${ROUND} where code = $1`, [code]);
  return rows[0]!;
}

function refuse(code: string, message: string): never {
  throw new HttpError(409, code, message);
}

export async function readiness(tx: Tx, code: RoundCode): Promise<Check[]> {
  const round = await find(tx, code);
  const checks: Check[] = [];
  if (round.status !== 'pending') {
    checks.push({ label: `${roundNames[code]} has already started`, level: 'blocked' });
  }

  const { rows } = await tx.query<{ code: RoundCode; status: RoundStatus; position: number }>(
    'select code, status, position from rounds',
  );
  const previous = rows.find((other) => other.position === round.position - 1);
  if (previous && previous.status !== 'closed') {
    checks.push({ label: `${roundNames[previous.code]} must be closed first`, level: 'blocked' });
  }
  const active = rows.find((other) => other.code !== code && ['running', 'paused'].includes(other.status));
  if (active) checks.push({ label: `${roundNames[active.code]} is still open`, level: 'blocked' });

  const owner = hooks.get(code);
  if (!owner) {
    const level = ownerRequired() ? 'blocked' : 'warning';
    return [...checks, { label: 'Checks and settlement for this round are not built yet', level }];
  }
  return [...checks, ...(await owner.check(tx))];
}

const announce = (tx: Tx) => notify(tx, 'public', 'round');

const record = (tx: Tx, actorId: string, action: string, code: RoundCode, after?: unknown) =>
  audit(tx, { actorId, action: `round.${action}`, entity: 'round', entityId: code, after });

export async function start(tx: Tx, code: RoundCode, actorId: string): Promise<void> {
  await lockRounds(tx);
  const blocked = (await readiness(tx, code)).filter((check) => check.level === 'blocked');
  if (blocked.length) refuse('not_ready', blocked.map((check) => check.label).join('. '));
  await hooks.get(code)?.onStart?.(tx);
  await tx.query(
    `update rounds set status = 'running', started_at = clock_timestamp(),
       ends_at = clock_timestamp() + make_interval(secs => duration_seconds)
     where code = $1`,
    [code],
  );
  await record(tx, actorId, 'start', code);
  announce(tx);
}

export async function pause(tx: Tx, code: RoundCode, actorId: string): Promise<void> {
  await lockRounds(tx);
  const { rows } = await tx.query<{ remaining_ms: string }>(
    `update rounds set status = 'paused', ends_at = null,
       remaining_ms = round(extract(epoch from ends_at - clock_timestamp()) * 1000)
     where code = $1 and status = 'running' returning remaining_ms`,
    [code],
  );
  if (!rows[0]) refuse('round_not_running', `${roundNames[code]} is not running`);
  await record(tx, actorId, 'pause', code, { remainingMs: Number(rows[0].remaining_ms) });
  announce(tx);
}

export async function resume(tx: Tx, code: RoundCode, actorId: string): Promise<void> {
  await lockRounds(tx);
  const { rowCount } = await tx.query(
    `update rounds set status = 'running', remaining_ms = null,
       ends_at = clock_timestamp() + make_interval(secs => remaining_ms / 1000.0)
     where code = $1 and status = 'paused'`,
    [code],
  );
  if (!rowCount) refuse('round_not_paused', `${roundNames[code]} is not paused`);
  await record(tx, actorId, 'resume', code);
  announce(tx);
}

export async function close(tx: Tx, code: RoundCode, actorId: string, confirmJudgeErrors: boolean): Promise<void> {
  await lockRounds(tx);
  const round = await find(tx, code);
  if (round.status !== 'running' && round.status !== 'paused') {
    refuse('round_not_running', `${roundNames[code]} is not open`);
  }

  const extra = await tx.query<{ seconds: number }>(
    'select coalesce(max(seconds), 0)::int as seconds from extra_time where round_code = $1',
    [code],
  );
  const left = round.left_ms + extra.rows[0]!.seconds * 1000;
  if (left > -CLOSE_GRACE_MS) {
    const wait = Math.ceil((left + CLOSE_GRACE_MS) / 1000);
    refuse('time_remaining', `The round can be closed in ${wait} seconds, after the last deadline`);
  }

  const unjudged = await tx.query<{ status: string; name: string; title: string }>(
    `select s.status, u.display_name as name, p.title
       from submissions s
       join team_members m on m.id = s.member_id
       join users u on u.id = m.user_id
       join problems p on p.id = s.problem_id
      where s.round_code = $1 and s.kind = 'submit' and s.status <> 'judged'`,
    [code],
  );
  const waiting = unjudged.rows.filter((row) => row.status !== 'judge_error');
  if (waiting.length) refuse('still_judging', `${waiting.length} submissions are still waiting to be judged`);
  const failed = unjudged.rows;
  if (failed.length && !confirmJudgeErrors) {
    const list = failed.map((row) => `${row.name}: ${row.title}`).join(', ');
    refuse('judge_errors', `Judging failed for ${list}. Confirm to close without them`);
  }

  const owner = hooks.get(code);
  if (!owner && ownerRequired()) refuse('not_ready', `Settlement for ${roundNames[code]} is not built`);
  await owner?.onClose(tx);
  await tx.query(
    `update rounds set status = 'closed', closed_at = clock_timestamp(), ends_at = null, remaining_ms = null
     where code = $1`,
    [code],
  );
  await record(tx, actorId, 'close', code, { judgeErrors: failed.length });
  announce(tx);
}

export async function grantExtraTime(
  tx: Tx,
  code: RoundCode,
  actorId: string,
  { memberId, seconds }: { memberId: string; seconds: number },
): Promise<void> {
  await lockRounds(tx);
  const round = await find(tx, code);
  if (round.status !== 'running' && round.status !== 'paused') {
    refuse('round_not_running', `${roundNames[code]} is not open`);
  }
  const member = await tx.query<{ team_id: string }>('select team_id from team_members where id = $1', [memberId]);
  if (!member.rows[0]) throw new HttpError(404, 'not_found', 'No such member');

  // Extra time counts from the round's end, so a short grant long after it would give nothing.
  if (round.left_ms + seconds * 1000 <= 0) {
    const needed = Math.floor(-round.left_ms / 1000) + 1;
    refuse('extra_time_too_short', `The round ended a while ago. Give at least ${needed} seconds`);
  }

  const before = await tx.query<{ seconds: number }>(
    'select seconds from extra_time where round_code = $1 and member_id = $2',
    [code, memberId],
  );
  await tx.query(
    `insert into extra_time (round_code, member_id, seconds, granted_by) values ($1, $2, $3, $4)
     on conflict (round_code, member_id) do update set seconds = excluded.seconds, granted_by = excluded.granted_by`,
    [code, memberId, seconds, actorId],
  );
  await audit(tx, {
    actorId,
    action: 'round.extra_time',
    entity: 'team_member',
    entityId: memberId,
    before: before.rows[0] && { round: code, seconds: before.rows[0].seconds },
    after: { round: code, seconds },
  });
  notify(tx, `team:${member.rows[0].team_id}`, 'round');
}

/** What the round control screen shows besides the readiness checks. */
export async function overview(tx: Tx): Promise<RoundsOverview> {
  const label = `t.code || ' · ' || u.display_name`;
  const people = `team_members m join users u on u.id = m.user_id join teams t on t.id = m.team_id`;
  const rounds = await tx.query<RoundsOverview['rounds'][number]>('select code, status from rounds order by position');
  const extraTime = await tx.query<RoundsOverview['extraTime'][number]>(
    `select e.round_code as round, ${label} as member, e.seconds
       from extra_time e join ${people} on m.id = e.member_id order by e.round_code, 2`,
  );
  const members = await tx.query<RoundsOverview['members'][number]>(
    `select m.id, ${label} as label from ${people} where t.withdrawn_at is null order by 2`,
  );
  const queue = await tx.query<RoundsOverview['queue']>(
    `select count(*) filter (where status in ('queued', 'judging'))::int as waiting,
            count(*) filter (where status = 'judge_error')::int as failed
       from submissions where kind = 'submit'`,
  );
  return { rounds: rounds.rows, extraTime: extraTime.rows, members: members.rows, queue: queue.rows[0]! };
}
