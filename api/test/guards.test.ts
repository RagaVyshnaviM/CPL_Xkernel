import { createHmac, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { loginEmail, Me } from '@cpl/shared';
import { createClient } from '@supabase/supabase-js';
import express from 'express';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createApp, errorHandler } from '../src/app.ts';
import { createAccount, localAdmin } from '../src/auth/accounts.ts';
import { requireOrganiser, requireSuperAdmin, requireTeamAdmin, requireUser } from '../src/auth/guards.ts';
import { config } from '../src/config.ts';
import { pool } from '../src/db/pool.ts';

const guards = { requireUser, requireTeamAdmin, requireOrganiser, requireSuperAdmin };
type Guard = keyof typeof guards;

const callers = ['member', 'teamAdmin', 'organiser', 'superAdmin', 'disabled'] as const;
type Caller = (typeof callers)[number];

const allowed: Record<Guard, Caller[]> = {
  requireUser: ['member', 'teamAdmin', 'organiser', 'superAdmin'],
  requireTeamAdmin: ['teamAdmin'],
  requireOrganiser: ['organiser', 'superAdmin'],
  requireSuperAdmin: ['superAdmin'],
};

const run = randomUUID().slice(0, 8);
const password = randomUUID();
const { admin, env } = localAdmin();
const ids = {} as Record<Caller, string>;
const tokens = {} as Record<Caller, string>;
let teamId: string;
let base: string;
let close: () => void;

const signInClient = () =>
  createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });

beforeAll(async () => {
  const team = await pool.query<{ id: string }>('insert into teams (code, name) values ($1, $1) returning id', [
    `test-${run}`,
  ]);
  teamId = team.rows[0]!.id;

  for (const caller of callers) {
    const loginCode = `${caller}-${run}`.toLowerCase();
    const participant = caller === 'member' || caller === 'teamAdmin' || caller === 'disabled';
    ids[caller] = await createAccount(admin, {
      loginCode,
      password,
      name: caller,
      role: participant ? 'participant' : caller === 'organiser' ? 'organiser' : 'super_admin',
      ...(participant && { teamId, isTeamAdmin: caller === 'teamAdmin' }),
    });
    const { data, error } = await signInClient().auth.signInWithPassword({ email: loginEmail(loginCode), password });
    if (error) throw error;
    tokens[caller] = data.session.access_token;
  }
  await pool.query('update users set disabled_at = now() where id = $1', [ids.disabled]);

  const app = express();
  for (const [name, guard] of Object.entries(guards)) {
    app.get(`/${name}`, guard, (req, res) => res.json(req.ctx));
  }
  app.use(errorHandler);
  app.use(createApp());
  const server = app.listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});

afterAll(async () => {
  close?.();
  for (const id of Object.values(ids)) await admin.auth.admin.deleteUser(id);
  await pool.query('delete from teams where id = $1', [teamId]);
  await pool.end();
});

async function get(path: string, token?: string) {
  const res = await fetch(base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.status, body: await res.json() };
}

describe.each(Object.keys(guards) as Guard[])('%s', (guard) => {
  test.each(callers)('%s', async (caller) => {
    const res = await get(`/${guard}`, tokens[caller]);
    expect(res.status).toBe(allowed[guard].includes(caller) ? 200 : 403);
  });

  test('refuses no login', async () => {
    expect((await get(`/${guard}`)).status).toBe(401);
  });

  test('refuses an expired login', async () => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({
      sub: ids.superAdmin,
      role: 'authenticated',
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) - 60,
    })}`;
    const signature = createHmac('sha256', env.JWT_SECRET!).update(body).digest('base64url');
    expect((await get(`/${guard}`, `${body}.${signature}`)).status).toBe(401);
  });
});

test('a token with an edited payload is refused', async () => {
  const [header, payload, signature] = tokens.member.split('.') as [string, string, string];
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const edited = Buffer.from(JSON.stringify({ ...claims, sub: ids.superAdmin })).toString('base64url');
  expect((await get('/requireUser', `${header}.${edited}.${signature}`)).status).toBe(401);
});

test('a token that is not a token is refused', async () => {
  expect((await get('/requireUser', 'nonsense')).status).toBe(401);
});

test.each([
  ['member', 'participant', false, true],
  ['teamAdmin', 'participant', true, true],
  ['organiser', 'organiser', false, false],
] as const)('GET /api/me for %s', async (caller, role, isTeamAdmin, hasTeam) => {
  const res = await get('/api/me', tokens[caller]);
  expect(res.status).toBe(200);
  const me = Me.parse(res.body);
  expect(me).toMatchObject({ role, isTeamAdmin, name: caller });
  expect(me.team?.id).toBe(hasTeam ? teamId : undefined);
});

test('nobody can sign themselves up', async () => {
  const { error } = await signInClient().auth.signUp({ email: loginEmail(`intruder-${run}`), password });
  expect(error?.code).toBe('signup_disabled');
});

test.each([{ alg: 1, kid: 'x' }, null])('a token with the header %j is refused, not a server error', async (header) => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = `${part(header)}.${part({ sub: ids.member, exp: 9999999999 })}.c2ln`;
  expect((await get('/requireUser', token)).status).toBe(401);
});

test('a signed-in session cannot change the password without the current one', async () => {
  const client = signInClient();
  await client.auth.signInWithPassword({ email: loginEmail(`member-${run}`), password });
  const { error } = await client.auth.updateUser({ password: 'someone-elses-choice' });
  expect(error).not.toBeNull();
});

test('a failed account leaves no login behind', async () => {
  const loginCode = `retry-${run}`;
  const account = { loginCode, password, name: 'retry', role: 'participant' as const };
  await expect(createAccount(admin, { ...account, teamId: randomUUID() })).rejects.toThrow();
  const id = await createAccount(admin, account); // the same code works again
  await admin.auth.admin.deleteUser(id);
});
