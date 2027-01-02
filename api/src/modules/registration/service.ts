import { randomInt } from 'node:crypto';
import { loginEmail, type Slip } from '@cpl/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { audit } from '../../db/audit.ts';
import { pool } from '../../db/pool.ts';
import { withTx, type Tx } from '../../db/tx.ts';
import { HttpError } from '../../errors.ts';
import { notify } from '../../realtime/io.ts';
import { checkFile, type ImportTeam } from './rules.ts';

// No 0/o, 1/l/i: these are typed from a printed slip.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newPassword = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

// ponytail: one flag in memory, enough for the single API instance the spec runs.
let importing = false;

const invalid = (errors: string[]) => new HttpError(400, 'invalid_file', errors.join('\n'));

async function assertImportable(db: Tx | typeof pool, teams: ImportTeam[], slips: Slip[]): Promise<void> {
  const settings = await db.query('select 1 from competition_settings where registration_locked_at is not null');
  if (settings.rowCount) throw new HttpError(409, 'registration_locked', 'Registration is locked');

  const existing = await db.query<{ code: string; name: string }>('select lower(code) as code, lower(name) as name from teams');
  const taken = await db.query<{ login_code: string }>('select login_code from users where login_code = any($1)', [
    slips.map((slip) => slip.loginCode),
  ]);
  const errors = teams.flatMap((team) => {
    if (existing.rows.some((row) => row.code === team.code.toLowerCase())) {
      return [`Line ${team.line}: team ${team.code} already exists`];
    }
    if (existing.rows.some((row) => row.name === team.name.toLowerCase())) {
      return [`Line ${team.line}: a team called "${team.name}" already exists`];
    }
    if (taken.rows.some((row) => row.login_code.startsWith(`${team.code.toLowerCase()}-`))) {
      return [`Line ${team.line}: logins for ${team.code} already exist`];
    }
    return [];
  });
  if (errors.length) throw invalid(errors);
}

/** Runs `task` for every item, a few at a time. Waits for all of them, then throws the first failure. */
async function inBatches<T>(items: T[], task: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += 8) {
    const results = await Promise.allSettled(items.slice(i, i + 8).map(task));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}

/** Logins with these emails that have no user row: left by a crash in the middle of an import. */
async function removeLeftovers(admin: SupabaseClient, emails: string[]): Promise<void> {
  const { rows } = await pool.query<{ id: string }>(
    `select a.id from auth.users a
      where a.email = any($1) and not exists (select 1 from users u where u.id = a.id)`,
    [emails],
  );
  await inBatches(rows, async ({ id }) => {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw error;
  });
}

async function run(admin: SupabaseClient, csv: string, actorId: string): Promise<{ slips: Slip[] }> {
  const size = await pool.query<{ team_size_max: number }>('select team_size_max from competition_settings');
  const { teams, errors } = checkFile(csv, size.rows[0]!.team_size_max);
  if (errors.length) throw invalid(errors);

  const slips: Slip[] = teams.flatMap((team) =>
    team.members.map((member, i) => ({
      teamCode: team.code,
      teamName: team.name,
      memberName: member.name,
      isTeamAdmin: member.isTeamAdmin,
      loginCode: `${team.code.toLowerCase()}-${i + 1}`,
      password: newPassword(),
    })),
  );
  await assertImportable(pool, teams, slips);
  await removeLeftovers(admin, slips.map((slip) => loginEmail(slip.loginCode)));

  // Logins first, outside any transaction: they are slow. The rows then go in all together.
  const ids = new Map<string, string>();
  try {
    await inBatches(slips, async (slip) => {
      const { data, error } = await admin.auth.admin.createUser({
        email: loginEmail(slip.loginCode),
        password: slip.password,
        email_confirm: true,
      });
      if (error) throw error;
      ids.set(slip.loginCode, data.user.id);
    });

    await withTx(async (tx) => {
      await assertImportable(tx, teams, slips); // it may have been locked in the meantime
      for (const team of teams) {
        const { rows } = await tx.query<{ id: string }>('insert into teams (code, name) values ($1, $2) returning id', [
          team.code,
          team.name,
        ]);
        for (const slip of slips.filter((other) => other.teamCode === team.code)) {
          const userId = ids.get(slip.loginCode)!;
          await tx.query('insert into users (id, login_code, display_name) values ($1, $2, $3)', [
            userId,
            slip.loginCode,
            slip.memberName,
          ]);
          await tx.query(
            `with member as (
               insert into team_members (team_id, user_id, is_team_admin) values ($1, $2, $3) returning id
             )
             insert into registrations (member_id) select id from member`,
            [rows[0]!.id, userId, slip.isTeamAdmin],
          );
        }
      }
      await audit(tx, {
        actorId,
        action: 'registration.import',
        entity: 'team',
        after: { teams: teams.map((team) => team.code), members: slips.length },
      });
      notify(tx, 'organisers', 'team');
    });
  } catch (error) {
    // Best effort; anything missed here is removed by removeLeftovers next time.
    await Promise.allSettled([...ids.values()].map((id) => admin.auth.admin.deleteUser(id)));
    throw error;
  }
  return { slips };
}

/** Imports the whole file or nothing. */
export async function importTeams(admin: SupabaseClient, csv: string, actorId: string): Promise<{ slips: Slip[] }> {
  if (importing) throw new HttpError(409, 'import_running', 'Another import is still running');
  importing = true;
  try {
    return await run(admin, csv, actorId);
  } finally {
    importing = false;
  }
}
