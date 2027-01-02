import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { loginEmail, type Topic } from '@cpl/shared';
import { createClient } from '@supabase/supabase-js';
import express from 'express';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { z } from 'zod';
import { createApp, errorHandler } from '../src/app.ts';
import { createAccount, localAdmin } from '../src/auth/accounts.ts';
import { config } from '../src/config.ts';
import { audit } from '../src/db/audit.ts';
import { pool } from '../src/db/pool.ts';
import { withTx } from '../src/db/tx.ts';
import { attachRealtime, notify, type Room } from '../src/realtime/io.ts';

const run = randomUUID().slice(0, 8);
const password = randomUUID();
const { admin } = localAdmin();
const userIds: string[] = [];
const teamIds: string[] = [];
const tokens: Record<string, string> = {};
const sockets: Record<string, Socket> = {};
const heard: Record<string, Topic[]> = {};
let base: string;
const server = createServer(createApp());
const realtime = attachRealtime(server);

const connect = (token: string | undefined) =>
  io(base, { path: '/api/socket.io', auth: { token }, reconnection: false });

const connected = (socket: Socket) =>
  new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', reject);
  });

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;

  for (const who of ['teamA', 'teamB', 'organiser'] as const) {
    let teamId: string | undefined;
    if (who !== 'organiser') {
      const { rows } = await pool.query<{ id: string }>(
        'insert into teams (code, name) values ($1, $1) returning id',
        [`${who}-${run}`],
      );
      teamId = rows[0]!.id;
      teamIds.push(teamId);
    }
    const loginCode = `rt-${who}-${run}`.toLowerCase();
    userIds.push(
      await createAccount(admin, {
        loginCode,
        password,
        name: who,
        role: teamId ? 'participant' : 'organiser',
        teamId,
      }),
    );
    const client = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
    const { data, error } = await client.auth.signInWithPassword({ email: loginEmail(loginCode), password });
    if (error) throw error;
    tokens[who] = data.session.access_token;

    const socket = connect(tokens[who]);
    socket.on('changed', ({ topic }: { topic: Topic }) => heard[who]!.push(topic));
    sockets[who] = socket;
    await connected(socket);
  }
});

beforeEach(() => {
  for (const who of Object.keys(sockets)) heard[who] = [];
});

afterAll(async () => {
  Object.values(sockets).forEach((socket) => socket.close());
  await realtime.close();
  for (const id of userIds) await admin.auth.admin.deleteUser(id);
  await pool.query('delete from teams where id = any($1)', [teamIds]);
  await pool.end();
});

/** Sends the notifications, then a marker to everyone, and waits until the marker arrives. */
async function send(...notices: [Room, Topic][]) {
  const marker = Object.values(sockets).map(
    (socket) =>
      new Promise<void>((resolve) => {
        const listen = ({ topic }: { topic: Topic }) => {
          if (topic !== 'leaderboard') return;
          socket.off('changed', listen);
          resolve();
        };
        socket.on('changed', listen);
      }),
  );
  await withTx(async (tx) => {
    for (const [room, topic] of notices) notify(tx, room, topic);
    notify(tx, 'public', 'leaderboard');
  });
  await Promise.all(marker);
  const without = (topics: Topic[]) => topics.filter((topic) => topic !== 'leaderboard');
  return { teamA: without(heard.teamA!), teamB: without(heard.teamB!), organiser: without(heard.organiser!) };
}

test('a team room reaches that team and the organisers only', async () => {
  expect(await send([`team:${teamIds[0]!}`, 'purse'])).toEqual({ teamA: ['purse'], teamB: [], organiser: ['purse'] });
});

test('the organisers room reaches organisers only, and public reaches everyone', async () => {
  expect(await send(['organisers', 'submission'], ['public', 'round'])).toEqual({
    teamA: ['round'],
    teamB: ['round'],
    organiser: ['submission', 'round'],
  });
});

test('a browser cannot put itself into a room', async () => {
  for (const event of ['join', 'subscribe']) {
    sockets.teamB!.emit(event, `team:${teamIds[0]!}`);
    sockets.teamB!.emit(event, 'organisers');
  }
  const got = await send([`team:${teamIds[0]!}`, 'purse'], ['organisers', 'submission']);
  expect(got.teamB).toEqual([]);
});

test('nothing is sent or saved when the transaction fails', async () => {
  const action = `test.rollback.${run}`;
  await expect(
    withTx(async (tx) => {
      await audit(tx, { actorId: null, action, entity: 'test' });
      notify(tx, 'public', 'round');
      throw new Error('boom');
    }),
  ).rejects.toThrow('boom');
  expect((await send()).teamA).toEqual([]);
  expect((await pool.query('select 1 from audit_logs where action = $1', [action])).rowCount).toBe(0);
});

test('audit saves the change with the transaction', async () => {
  const action = `test.commit.${run}`;
  await withTx((tx) =>
    audit(tx, { actorId: null, action, entity: 'team', entityId: 'x', before: { n: 1 }, after: [2], reason: 'why' }),
  );
  const { rows } = await pool.query('select * from audit_logs where action = $1', [action]);
  expect(rows[0]).toMatchObject({ entity: 'team', entity_id: 'x', before: { n: 1 }, after: [2], reason: 'why' });
});

test.each([undefined, 'nonsense'])('a connection with token %s is refused', async (token) => {
  const socket = connect(token);
  await expect(connected(socket)).rejects.toThrow('Sign in again');
  socket.close();
});

test.each([
  ['{not json', 'invalid_input'],
  ['{"n":"one"}', 'invalid_input'],
])('the body %s gets the shared error format', async (body, code) => {
  const app = express();
  app.post('/n', express.json(), (req, res) => res.json(z.object({ n: z.number() }).parse(req.body)));
  app.use(errorHandler);
  const probe = app.listen(0);
  try {
    const res = await fetch(`http://localhost:${(probe.address() as AddressInfo).port}/n`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code } });
  } finally {
    probe.close();
  }
});
