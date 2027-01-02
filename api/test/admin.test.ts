// These tests change the rounds and one setting of the LOCAL database, then put them back.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AuditLog, loginEmail, NewPassword, Organisers, SOCKET_PATH } from '@cpl/shared';
import { createClient } from '@supabase/supabase-js';
import { io } from 'socket.io-client';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.ts';
import { createAccount, localAdmin } from '../src/auth/accounts.ts';
import { config } from '../src/config.ts';
import { pool } from '../src/db/pool.ts';
import { attachRealtime } from '../src/realtime/io.ts';

const run = randomUUID().slice(0, 6);
const password: string = randomUUID();
const { admin } = localAdmin();
const server = createServer(createApp());
const realtime = attachRealtime(server);
let base: string;
const ids = { boss: '', organiser: '', member: '' };
const tokens = { boss: '', organiser: '', member: '' };
type Who = keyof typeof ids;
let teamId: string;
let memberId: string;

const signIn = async (loginCode: string, pass = password) => {
  const client = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: loginEmail(loginCode), password: pass });
  if (error) throw error;
  return data.session.access_token;
};

const resetRounds = async () => {
  await pool.query('delete from extra_time');
  await pool.query(
    `update rounds set status = 'pending', started_at = null, ends_at = null, remaining_ms = null, closed_at = null`,
  );
};

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  await resetRounds();
  const team = await pool.query<{ id: string }>('insert into teams (code, name) values ($1, $1) returning id', [
    `ad-${run}`,
  ]);
  teamId = team.rows[0]!.id;
  for (const [who, role] of [
    ['boss', 'super_admin'],
    ['organiser', 'organiser'],
    ['member', 'participant'],
  ] as const) {
    ids[who] = await createAccount(admin, {
      loginCode: `ad-${who}-${run}`,
      password,
      name: `${who} ${run}`,
      role,
      teamId: who === 'member' ? teamId : undefined,
    });
    tokens[who] = await signIn(`ad-${who}-${run}`);
  }
  const member = await pool.query<{ id: string }>('select id from team_members where user_id = $1', [ids.member]);
  memberId = member.rows[0]!.id;
});

afterAll(async () => {
  await resetRounds();
  await pool.query('delete from auth.users where email like $1', [`a${run}%`]);
  await pool.query('delete from teams where code like $1', [`a${run}%`]);
  await admin.auth.admin.deleteUser(ids.member);
  await pool.query('delete from teams where id = $1', [teamId]);
  // The audit log cannot be edited, so accounts named in it stay, disabled.
  await pool.query('update users set disabled_at = now() where id = $1 or id = $2 or login_code like $3', [
    ids.boss,
    ids.organiser,
    `ad-%-${run}`,
  ]);
  await realtime.close();
  await pool.end();
});

async function call(who: Who | string, path: string, method = 'GET', body?: object) {
  const token = who in tokens ? tokens[who as Who] : who;
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const create = (loginCode: string) => call('boss', '/admin/organisers', 'POST', { loginCode, name: 'New Person' });
const disable = (id: string, disabled: boolean) => call('boss', `/admin/organisers/${id}`, 'PATCH', { disabled });

test('only a Super Admin can see or change organiser accounts', async () => {
  for (const who of ['member', 'organiser'] as const) {
    expect((await call(who, '/admin/organisers')).status).toBe(403);
    expect((await call(who, '/admin/organisers', 'POST', { loginCode: 'x', name: 'x' })).status).toBe(403);
    expect((await call(who, `/admin/organisers/${ids.organiser}`, 'PATCH', { disabled: true })).status).toBe(403);
  }
  expect((await call('member', '/admin/audit')).status).toBe(403);
});

test('a new organiser can sign in, and disabling takes effect at once', async () => {
  const code = `ad-new-${run}`;
  const res = await create(code);
  expect(res.status).toBe(200);
  const token = await signIn(code, NewPassword.parse(res.body).password);
  expect((await call(token, '/admin/audit')).status).toBe(200);

  const socket = io(base, { path: SOCKET_PATH, auth: { token }, reconnection: false });
  await new Promise<void>((resolve) => socket.once('connect', resolve));
  const dropped = new Promise((resolve) => socket.once('disconnect', resolve));

  const listed = Organisers.parse((await call('boss', '/admin/organisers')).body);
  const id = listed.find((organiser) => organiser.loginCode === code)!.id;
  expect((await disable(id, true)).status).toBe(200);
  await dropped;
  expect((await call(token, '/admin/audit')).body.error.code).toBe('account_disabled');

  expect((await disable(id, false)).status).toBe(200);
  expect((await call(token, '/admin/audit')).status).toBe(200);
});

test('a taken or unusable login code is refused', async () => {
  expect((await create(`AD-ORGANISER-${run}`)).body.error.code).toBe('login_taken');
  expect((await create('has spaces')).status).toBe(400);
});

test('a Super Admin, or a participant, cannot be disabled here', async () => {
  for (const id of [ids.boss, ids.member, randomUUID() as string]) {
    expect((await disable(id, true)).status).toBe(404);
  }
});

test('every organiser action appears in the log with who, what, when and the change', async () => {
  const round = (action: string, body?: object) => call('organiser', `/admin/rounds/round1/${action}`, 'POST', body);
  const cooldown = (await pool.query('select run_cooldown_seconds as s from competition_settings')).rows[0].s as number;
  const change = (value: number) =>
    call('organiser', '/admin/settings', 'PATCH', { changes: { run_cooldown_seconds: value } });

  await change(cooldown + 1);
  await change(cooldown);
  await round('start');
  await round('pause');
  await round('resume');
  await round('extra-time', { memberId, seconds: 60 });
  await pool.query('delete from extra_time');
  await pool.query(`update rounds set ends_at = now() - interval '10 seconds' where code = 'round1'`);
  await round('close');
  await call('organiser', '/admin/import', 'POST', {
    csv: `team_code,team_name,member_name,is_team_admin\na${run},Audit ${run},Asha,yes`,
  });
  const made = await create(`ad-logged-${run}`);
  expect(made.status).toBe(200);

  const log = AuditLog.parse((await call('organiser', '/admin/audit')).body);
  const mine = log.filter((entry) => entry.actor?.includes(run));
  expect(mine.map((entry) => entry.action)).toEqual(
    expect.arrayContaining([
      'settings.update', 'round.start', 'round.pause', 'round.resume', 'round.extra_time', 'round.close',
      'registration.import', 'organiser.create', 'organiser.disable', 'organiser.enable',
    ]),
  );
  const extra = mine.find((entry) => entry.action === 'round.extra_time')!;
  expect(extra).toMatchObject({ target: `member ${run}`, after: { round: 'round1', seconds: 60 } });
  expect(extra.actor).toBe(`organiser ${run} (ad-organiser-${run})`);
  expect(Date.parse(extra.createdAt)).toBeGreaterThan(Date.now() - 60_000);
  // Passwords never reach the log.
  expect(JSON.stringify(log)).not.toContain(NewPassword.parse(made.body).password);

  const older = AuditLog.parse((await call('organiser', `/admin/audit?before=${log[0]!.id}`)).body);
  expect(older[0]!.id).toBeLessThan(log[0]!.id);
});
