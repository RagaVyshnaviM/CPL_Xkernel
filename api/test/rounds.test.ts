// These tests reset the rounds of the LOCAL database.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { loginEmail, State, type RoundCode } from '@cpl/shared';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.ts';
import { createAccount, localAdmin } from '../src/auth/accounts.ts';
import { config } from '../src/config.ts';
import { pool } from '../src/db/pool.ts';
import { withTx } from '../src/db/tx.ts';
import { assertCanAct, lockRounds, registerRound, type Check } from '../src/modules/rounds/service.ts';

const run = randomUUID().slice(0, 8);
const password = randomUUID();
const { admin } = localAdmin();
type Who = 'organiser' | 'a1' | 'a2' | 'b1';
const users = {} as Record<Who, string>;
const tokens = {} as Record<Who, string>;
const members = {} as Record<Who, string>;
const teamIds: string[] = [];
const server = createApp().listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;

// What the round's owner would plug in, controlled by each test.
let checks: Check[] = [];
let settle: () => Promise<void> = async () => {};
for (const code of ['round1', 'auction', 'finale'] as const) {
  registerRound(code, {
    check: async () => checks,
    onClose: async (tx) => {
      await tx.query('insert into audit_logs (action, entity) values ($1, $2)', [`settled.${run}`, code]);
      await settle();
    },
  });
}

async function resetRounds() {
  await pool.query('delete from extra_time');
  await pool.query(
    `update rounds set status = 'pending', started_at = null, ends_at = null, remaining_ms = null, closed_at = null`,
  );
}

beforeAll(async () => {
  for (const team of ['a', 'b']) {
    const { rows } = await pool.query<{ id: string }>('insert into teams (code, name) values ($1, $1) returning id', [
      `r${team}-${run}`,
    ]);
    teamIds.push(rows[0]!.id);
  }
  for (const who of ['organiser', 'a1', 'a2', 'b1'] as const) {
    const loginCode = `ro-${who}-${run}`;
    const teamId = who === 'organiser' ? undefined : teamIds[who.startsWith('a') ? 0 : 1];
    users[who] = await createAccount(admin, {
      loginCode,
      password,
      name: who,
      role: teamId ? 'participant' : 'organiser',
      teamId,
    });
    if (teamId) {
      const { rows } = await pool.query<{ id: string }>('select id from team_members where user_id = $1', [users[who]]);
      members[who] = rows[0]!.id;
    }
    const client = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
    const { data, error } = await client.auth.signInWithPassword({ email: loginEmail(loginCode), password });
    if (error) throw error;
    tokens[who] = data.session.access_token;
  }
});

beforeEach(async () => {
  await resetRounds();
  checks = [];
  settle = async () => {};
});

afterAll(async () => {
  await resetRounds();
  server.close();
  // The audit log cannot be edited, so the organiser's account has to stay; it is disabled instead.
  await pool.query('update users set disabled_at = now() where id = $1', [users.organiser]);
  for (const who of ['a1', 'a2', 'b1'] as const) await admin.auth.admin.deleteUser(users[who]);
  await pool.query('delete from teams where id = any($1)', [teamIds]);
  await pool.end();
});

async function call(who: Who, path: string, body?: object, at = base) {
  const res = await fetch(`${at}/api${path}`, {
    method: path === '/state' || path.endsWith('/readiness') ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${tokens[who]}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const control = (code: RoundCode, action: string, body?: object) =>
  call('organiser', `/admin/rounds/${code}/${action}`, body);
const state = async (who: Who) => State.parse((await call(who, '/state')).body).round!;
const act = (who: Who, code: RoundCode = 'round1', receivedAt?: number) =>
  withTx((tx) => assertCanAct(tx, code, members[who], receivedAt));
/** Moves the end of the running round, instead of waiting for it. */
const endsIn = (seconds: number) =>
  pool.query(`update rounds set ends_at = now() + make_interval(secs => $1) where status = 'running'`, [seconds]);
const close = (code: RoundCode) =>
  pool.query(`update rounds set status = 'closed', closed_at = now() where code = $1`, [code]);
const settled = async () =>
  (await pool.query('select 1 from audit_logs where action = $1', [`settled.${run}`])).rowCount;
const status = async (code: RoundCode) =>
  (await pool.query<{ status: string }>('select status from rounds where code = $1', [code])).rows[0]!.status;

test('participants cannot control rounds', async () => {
  for (const action of ['start', 'pause', 'resume', 'close', 'extra-time']) {
    expect((await call('a1', `/admin/rounds/round1/${action}`, {})).status).toBe(403);
  }
  expect((await call('a1', '/admin/rounds/round1/readiness')).status).toBe(403);
});

test('before the start, state shows the first round with its full length', async () => {
  expect(await state('a1')).toEqual({ code: 'round1', status: 'pending', timeLeftMs: 2_100_000 });
  await expect(act('a1')).rejects.toMatchObject({ code: 'round_not_running' });
});

test('start, pause and resume keep the time left', async () => {
  expect((await control('round1', 'start')).status).toBe(200);
  await act('a1');
  await endsIn(100);
  expect((await control('round1', 'pause')).status).toBe(200);
  await expect(act('a1')).rejects.toMatchObject({ code: 'round_not_running' });
  const paused = await state('a1');
  expect(paused.status).toBe('paused');
  expect(paused.timeLeftMs).toBeGreaterThan(99_000);
  expect(paused.timeLeftMs).toBeLessThanOrEqual(100_000);
  expect((await control('round1', 'resume')).status).toBe(200);
  const resumed = await state('a1');
  expect(resumed.timeLeftMs).toBeGreaterThan(paused.timeLeftMs - 1000);
  expect(resumed.timeLeftMs).toBeLessThanOrEqual(paused.timeLeftMs);
});

test('a round cannot start out of order, and a blocked check is listed', async () => {
  expect((await control('auction', 'start')).body.error.message).toContain('Round 1 must be closed first');
  checks = [
    { label: 'Penalty cap is set', level: 'blocked' },
    { label: 'Difficulty differs', level: 'warning' },
  ];
  const res = await control('round1', 'start');
  expect(res.status).toBe(409);
  expect(res.body.error).toMatchObject({ code: 'not_ready', message: expect.stringContaining('Penalty cap is set') });
  const readiness = await call('organiser', '/admin/rounds/round1/readiness');
  expect(readiness.body).toEqual(expect.arrayContaining(checks));
  expect(await status('round1')).toBe('pending');
});

test('two starts at the same moment: only one succeeds', async () => {
  const both = await Promise.all([control('round1', 'start'), control('round1', 'start')]);
  expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
});

test('a pause waits for an action already being saved', async () => {
  await control('round1', 'start');
  let paused = false;
  let pause!: Promise<unknown>;
  await withTx(async (tx) => {
    await assertCanAct(tx, 'round1', members.a1);
    pause = control('round1', 'pause').then(() => (paused = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(paused).toBe(false);
  });
  await pause;
  expect(await status('round1')).toBe('paused');
});

test('an action arriving during a pause waits for it and is refused', async () => {
  await control('round1', 'start');
  let action!: Promise<unknown>;
  await withTx(async (tx) => {
    await lockRounds(tx);
    await tx.query(`update rounds set status = 'paused', remaining_ms = 5000, ends_at = null where code = 'round1'`);
    action = act('a1').catch((error: unknown) => error);
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  expect(await action).toMatchObject({ code: 'round_not_running' });
});

test('work received in time is accepted even if it is processed just after the end', async () => {
  await control('round1', 'start');
  await endsIn(-2);
  await expect(act('a1')).rejects.toMatchObject({ code: 'time_up' });
  await act('a1', 'round1', performance.now() - 5000);
});

test('waiting for the round lock does not turn late work into work in time', async () => {
  await control('round1', 'start');
  await endsIn(-1);
  let action!: Promise<unknown>;
  await withTx(async (tx) => {
    await lockRounds(tx);
    action = act('a1', 'round1', performance.now()).catch((error: unknown) => error);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  });
  expect(await action).toMatchObject({ code: 'time_up' });
});

test('someone who is not a team member cannot act', async () => {
  await control('round1', 'start');
  await expect(withTx((tx) => assertCanAct(tx, 'round1', randomUUID()))).rejects.toMatchObject({ code: 'forbidden' });
});

test('close allows a few seconds for work already on its way', async () => {
  await control('round1', 'start');
  await endsIn(-1);
  expect((await control('round1', 'close')).body.error.code).toBe('time_remaining');
});

test('in production, a round nobody settles cannot be closed', async () => {
  for (const code of ['round1', 'auction'] as const) await close(code);
  await control('betting', 'start');
  await endsIn(-5);
  process.env.NODE_ENV = 'production';
  try {
    expect((await control('betting', 'close')).body.error.code).toBe('not_ready');
  } finally {
    process.env.NODE_ENV = 'test';
  }
});

test('a round cannot be registered twice', () => {
  expect(() => registerRound('round1', { check: async () => [], onClose: async () => {} })).toThrow('already');
});

test('extra time is for one member, and setting it twice does not add up', async () => {
  await control('round1', 'start');
  await endsIn(-10);
  const grant = { memberId: members.a1, seconds: 70 };
  expect((await control('round1', 'extra-time', grant)).status).toBe(200);
  expect((await control('round1', 'extra-time', grant)).status).toBe(200);
  await act('a1');
  await expect(act('a2')).rejects.toMatchObject({ code: 'time_up' });
  expect((await state('a1')).timeLeftMs).toBeLessThanOrEqual(60_000);
  expect((await state('a1')).timeLeftMs).toBeGreaterThan(59_000);
  expect((await state('a2')).timeLeftMs).toBe(0);
});

test('extra time too short to matter is refused', async () => {
  await control('round1', 'start');
  await endsIn(-100);
  const res = await control('round1', 'extra-time', { memberId: members.a1, seconds: 30 });
  expect(res.body.error.code).toBe('extra_time_too_short');
});

test('in the finale, extra time for one member covers the whole team', async () => {
  for (const code of ['round1', 'auction', 'betting', 'round2'] as const) await close(code);
  await control('finale', 'start');
  await endsIn(-5);
  await control('finale', 'extra-time', { memberId: members.a1, seconds: 60 });
  await act('a2', 'finale');
  await expect(act('b1', 'finale')).rejects.toMatchObject({ code: 'time_up' });
  expect((await state('a2')).timeLeftMs).toBeGreaterThan(0);
});

test('close waits for the last deadline, including extra time, paused or not', async () => {
  await control('round1', 'start');
  expect((await control('round1', 'close')).body.error.code).toBe('time_remaining');
  await control('round1', 'extra-time', { memberId: members.a1, seconds: 600 });
  await endsIn(-5);
  expect((await control('round1', 'close')).body.error.code).toBe('time_remaining');
  await control('round1', 'pause');
  expect((await control('round1', 'close')).body.error.code).toBe('time_remaining');
  await pool.query('delete from extra_time');
  expect((await control('round1', 'close')).status).toBe(200);
  expect(await status('round1')).toBe('closed');
});

test('close is refused while a submission waits, and judge errors need confirming', async () => {
  await control('round1', 'start');
  const problem = await pool.query<{ id: string }>(
    `insert into problems (round, kind, title, statement, difficulty, reward)
     values ('round1', 'coding', $1, 'x', 'easy', 0) returning id`,
    [`Problem ${run}`],
  );
  const problemId = problem.rows[0]!.id;
  await pool.query(
    `insert into submissions (client_key, round_code, problem_id, team_id, member_id, kind, language_id, source)
     values (gen_random_uuid(), 'round1', $1, $2, $3, 'submit', 71, 'x')`,
    [problemId, teamIds[0], members.a1],
  );
  await endsIn(-5);
  try {
    expect((await control('round1', 'close')).body.error.code).toBe('still_judging');
    await pool.query(`update submissions set status = 'judge_error' where problem_id = $1`, [problemId]);
    const refused = await control('round1', 'close');
    expect(refused.body.error).toMatchObject({ code: 'judge_errors', message: expect.stringContaining(`Problem ${run}`) });
    expect((await control('round1', 'close', { confirmJudgeErrors: true })).status).toBe(200);
  } finally {
    await pool.query('delete from submissions where problem_id = $1', [problemId]);
    await pool.query('delete from problems where id = $1', [problemId]);
  }
});

test('if settlement fails, the round stays open and nothing changes', async () => {
  await control('round1', 'start');
  await endsIn(-5);
  const before = await settled();
  settle = async () => {
    throw new Error('settlement broke');
  };
  expect((await control('round1', 'close')).status).toBe(500);
  expect(await status('round1')).toBe('running');
  expect(await settled()).toBe(before);
  settle = async () => {};
  expect((await control('round1', 'close')).status).toBe(200);
  expect(await settled()).toBe(before! + 1);
});

test('after pause, an API restart and resume, the time left is unchanged', async () => {
  const port = 3911;
  const url = `http://localhost:${port}`;
  const startApi = async () => {
    const api = spawn(process.execPath, ['api/src/server.ts'], { env: { ...process.env, PORT: `${port}` } });
    await expect.poll(() => fetch(`${url}/api/health`).then((res) => res.ok, () => false), { timeout: 10_000 }).toBe(true);
    return api;
  };
  const stop = (api: ChildProcess) =>
    new Promise((resolve) => (api.once('exit', resolve), api.kill()));

  let api = await startApi();
  try {
    await call('organiser', '/admin/rounds/round1/start', undefined, url);
    await call('organiser', '/admin/rounds/round1/pause', undefined, url);
    const before = (await call('a1', '/state', undefined, url)).body.round.timeLeftMs;
    await stop(api);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    api = await startApi();
    expect((await call('a1', '/state', undefined, url)).body.round.timeLeftMs).toBe(before);
    await call('organiser', '/admin/rounds/round1/resume', undefined, url);
    const after = (await call('a1', '/state', undefined, url)).body.round.timeLeftMs;
    expect(before - after).toBeLessThan(1000);
  } finally {
    await stop(api);
  }
}, 30_000);
