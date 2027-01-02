import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { ImportResult, loginEmail } from '@cpl/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.ts';
import { createAccount, localAdmin } from '../src/auth/accounts.ts';
import { config } from '../src/config.ts';
import { pool } from '../src/db/pool.ts';
import { importTeams } from '../src/modules/registration/service.ts';

const run = randomUUID().slice(0, 6);
const password = randomUUID();
const { admin } = localAdmin();
const server = createApp().listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}`;
const tokens = { organiser: '', member: '' };
let organiserId: string;
let memberId: string;

const signIn = async (loginCode: string, pass: string) => {
  const client = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: loginEmail(loginCode), password: pass });
  if (error) throw error;
  return data.session.access_token;
};

/** `count` teams, alternately of 3 and 4. */
const file = (prefix: string, count: number) =>
  [
    'team_code,team_name,member_name,is_team_admin',
    ...Array.from({ length: count }, (_, t) =>
      Array.from(
        { length: 3 + (t % 2) },
        (_, m) => `${prefix}${t + 1},Team ${prefix}${t + 1},Person ${m + 1},${m === 0 ? 'yes' : 'no'}`,
      ),
    ).flat(),
  ].join('\n');

const post = async (token: string, csv: string) => {
  const res = await fetch(`${base}/api/admin/import`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ csv }),
  });
  return { status: res.status, body: await res.json() };
};

const count = async (sql: string, prefix: string) =>
  (await pool.query<{ n: number }>(sql, [`${prefix}%`])).rows[0]!.n;
const teamsWith = (prefix: string) => count('select count(*)::int as n from teams where code like $1', prefix);
const loginsWith = (prefix: string) =>
  count('select count(*)::int as n from auth.users where email like $1', prefix.toLowerCase());

beforeAll(async () => {
  organiserId = await createAccount(admin, { loginCode: `im-org-${run}`, password, name: 'o', role: 'organiser' });
  memberId = await createAccount(admin, { loginCode: `im-mem-${run}`, password, name: 'm', role: 'participant' });
  tokens.organiser = await signIn(`im-org-${run}`, password);
  tokens.member = await signIn(`im-mem-${run}`, password);
});

afterAll(async () => {
  await pool.query('update competition_settings set registration_locked_at = null');
  // Deleting a login removes its users and team_members rows too.
  await pool.query('delete from auth.users where email like $1', [`i${run}%`]);
  await pool.query('delete from teams where code like $1', [`i${run}%`]);
  // The audit log cannot be edited, so this organiser stays, disabled.
  await pool.query('update users set disabled_at = now() where id = $1', [organiserId]);
  await admin.auth.admin.deleteUser(memberId);
  server.close();
  await pool.end();
});

test('a participant cannot import', async () => {
  expect((await post(tokens.member, file(`i${run}x`, 1))).status).toBe(403);
});

test('a 40-team file imports, and every login on the slips works', async () => {
  const prefix = `i${run}a`;
  const res = await post(tokens.organiser, file(prefix, 40));
  expect(res.status).toBe(200);
  const { slips } = ImportResult.parse(res.body);
  expect(slips).toHaveLength(140);
  expect(new Set(slips.map((slip) => slip.password)).size).toBe(140);
  expect(await teamsWith(prefix)).toBe(40);
  for (let i = 0; i < slips.length; i += 10) {
    await Promise.all(slips.slice(i, i + 10).map((slip) => signIn(slip.loginCode, slip.password)));
  }
  const admins = await count(
    `select count(*)::int as n from team_members m join teams t on t.id = m.team_id
       join registrations r on r.member_id = m.id
      where t.code like $1 and m.is_team_admin and r.status = 'pending'`,
    prefix,
  );
  expect(admins).toBe(40);

  const again = await post(tokens.organiser, file(prefix, 1));
  expect(again.body.error).toMatchObject({ code: 'invalid_file', message: expect.stringContaining('Line 2:') });
}, 60_000);

test('one bad line rejects the whole file', async () => {
  const prefix = `i${run}b`;
  const res = await post(tokens.organiser, `${file(prefix, 2)}\n${prefix}9,Nine,,no`);
  expect(res.status).toBe(400);
  expect(res.body.error.message).toBe('Line 9: member_name is missing');
  expect(await teamsWith(prefix)).toBe(0);
  expect(await loginsWith(prefix)).toBe(0);
});

test('if account creation fails partway, nothing is left behind, and the file can be sent again', async () => {
  const prefix = `i${run}c`;
  let calls = 0;
  const failing = {
    auth: {
      admin: {
        createUser: (user: object) =>
          ++calls === 5
            ? Promise.resolve({ data: { user: null }, error: new Error('Supabase is down') })
            : admin.auth.admin.createUser(user),
        deleteUser: (id: string) => admin.auth.admin.deleteUser(id),
      },
    },
  } as unknown as SupabaseClient;
  await expect(importTeams(failing, file(prefix, 3), organiserId)).rejects.toThrow('Supabase is down');
  expect(await teamsWith(prefix)).toBe(0);
  expect(await loginsWith(prefix)).toBe(0);
  expect((await importTeams(admin, file(prefix, 3), organiserId)).slips).toHaveLength(10);
});

test('a login left over from a crash does not block the import', async () => {
  const prefix = `i${run}d`;
  await admin.auth.admin.createUser({ email: loginEmail(`${prefix}1-1`), password, email_confirm: true });
  const { slips } = await importTeams(admin, file(prefix, 1), organiserId);
  await signIn(slips[0]!.loginCode, slips[0]!.password);
});

test('two imports at the same moment: one is refused', async () => {
  const both = await Promise.all([1, 2].map(() => post(tokens.organiser, file(`i${run}e`, 2))));
  expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
});

test('nothing can be imported after registration is locked', async () => {
  await pool.query('update competition_settings set registration_locked_at = now()');
  const res = await post(tokens.organiser, file(`i${run}f`, 1));
  expect(res.body.error.code).toBe('registration_locked');
});
