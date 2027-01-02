// These tests change the settings and rounds of the LOCAL database, then put them back.
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { loginEmail, RoundsOverview, Settings } from '@cpl/shared';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createApp } from '../src/app.ts';
import { createAccount, localAdmin } from '../src/auth/accounts.ts';
import { config } from '../src/config.ts';
import { pool } from '../src/db/pool.ts';
import { withTx } from '../src/db/tx.ts';
import { getSettings } from '../src/modules/settings/service.ts';

const run = randomUUID().slice(0, 8);
const password = randomUUID();
const { admin } = localAdmin();
const server = createApp().listen(0);
const base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
const users = { organiser: '', member: '' };
const tokens = { organiser: '', member: '' };
let teamId: string;
let memberId: string;
let saved: { settings: object; cards: object[]; resources: object[]; rounds: object[] };

const json = async (sql: string) => (await pool.query<{ j: object }>(sql)).rows.map((row) => row.j);

async function restore() {
  await pool.query('delete from extra_time');
  for (const [table, key, rows] of [
    ['competition_settings', 'id', [saved.settings]],
    ['power_cards', 'code', saved.cards],
    ['finale_resources', 'code', saved.resources],
    ['rounds', 'code', saved.rounds],
  ] as const) {
    for (const row of rows) {
      const columns = Object.keys(row).filter((column) => column !== key);
      await pool.query(
        `update ${table} t set (${columns.join()}) = (select ${columns.map((c) => `r.${c}`).join()}
           from jsonb_populate_record(null::${table}, $1) r) where t.${key} = (jsonb_populate_record(null::${table}, $1)).${key}`,
        [JSON.stringify(row)],
      );
    }
  }
}

beforeAll(async () => {
  saved = {
    settings: (await json('select to_jsonb(s) as j from competition_settings s'))[0]!,
    cards: await json('select to_jsonb(s) as j from power_cards s'),
    resources: await json('select to_jsonb(s) as j from finale_resources s'),
    rounds: await json('select to_jsonb(s) as j from rounds s order by position'),
  };
  const team = await pool.query<{ id: string }>('insert into teams (code, name) values ($1, $1) returning id', [
    `se-${run}`,
  ]);
  teamId = team.rows[0]!.id;
  for (const who of ['organiser', 'member'] as const) {
    const loginCode = `se-${who}-${run}`;
    users[who] = await createAccount(admin, {
      loginCode,
      password,
      name: who,
      role: who === 'member' ? 'participant' : 'organiser',
      teamId: who === 'member' ? teamId : undefined,
    });
    const client = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
    const { data, error } = await client.auth.signInWithPassword({ email: loginEmail(loginCode), password });
    if (error) throw error;
    tokens[who] = data.session.access_token;
  }
  const member = await pool.query<{ id: string }>('select id from team_members where user_id = $1', [users.member]);
  memberId = member.rows[0]!.id;
});

beforeEach(async () => {
  await restore();
  await pool.query(
    `update rounds set status = 'pending', started_at = null, ends_at = null, remaining_ms = null, closed_at = null`,
  );
  await pool.query('update competition_settings set registration_locked_at = null');
});

afterAll(async () => {
  await restore();
  server.close();
  await pool.query('update users set disabled_at = now() where id = $1', [users.organiser]);
  await admin.auth.admin.deleteUser(users.member);
  await pool.query('delete from teams where id = $1', [teamId]);
  await pool.end();
});

async function call(who: 'organiser' | 'member', path: string, method = 'GET', body?: object) {
  const res = await fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${tokens[who]}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const list = async () => Settings.parse((await call('organiser', '/admin/settings')).body);
const get = async (key: string) => (await list()).find((setting) => setting.key === key)!;
const patch = (changes: Record<string, unknown>) => call('organiser', '/admin/settings', 'PATCH', { changes });
const begin = (code: string) =>
  pool.query(`update rounds set status = 'closed', closed_at = now() where code = $1`, [code]);

test('participants cannot see or change settings', async () => {
  expect((await call('member', '/admin/settings')).status).toBe(403);
  expect((await call('member', '/admin/settings', 'PATCH', { changes: {} })).status).toBe(403);
  expect((await call('member', '/admin/rounds')).status).toBe(403);
});

test('every setting in SPEC section 7 is listed', async () => {
  const keys = (await list()).map((setting) => setting.key);
  expect(keys).toEqual(
    expect.arrayContaining([
      'team_size_min', 'team_size_max', 'starting_purse', 'round1_purse_floor', 'round1_penalty',
      'round1_penalty_cap', 'buckets_per_team', 'bet_limit_percent', 'min_bet', 'bet_return_multiplier',
      'card.free_hit_shield.max_uses', 'card.impact_player.max_uses', 'card.drs_golden_pass.max_uses',
      'card.free_hit_shield.copies', 'card.impact_player.multiplier', 'finalist_count', 'oracle_free_queries',
      'resource.extra_queries.quantity', 'resource.extra_queries.cost', 'resource.hint.cost',
      'resource.test_replay.cost', 'resource.hint.max_per_team', 'language_ids',
      'duration.round1', 'duration.auction', 'duration.betting', 'duration.round2', 'duration.finale',
    ]),
  );
});

test('changes are saved, logged, and an undecided value can be set and cleared', async () => {
  await patch({ round1_penalty_cap: null });
  expect(await get('round1_penalty_cap')).toMatchObject({ value: null, undecided: true });
  const res = await patch({ round1_penalty_cap: 1_000_000, 'card.impact_player.max_uses': 2, 'duration.round1': 40 });
  expect(res.status).toBe(200);
  expect(await get('round1_penalty_cap')).toMatchObject({ value: 1_000_000, undecided: false });
  expect((await get('card.impact_player.max_uses')).value).toBe(2);
  expect((await get('duration.round1')).value).toBe(40);
  expect(await withTx(getSettings)).toMatchObject({ round1PenaltyCap: 1_000_000, startingPurse: 5_000_000 });
  const log = await pool.query(
    `select before, after from audit_logs where actor_id = $1 and action = 'settings.update' order by id desc limit 1`,
    [users.organiser],
  );
  expect(log.rows[0]).toMatchObject({ before: { 'duration.round1': 35 }, after: { 'duration.round1': 40 } });
  // "No limit" is a decision, not a gap.
  expect(await get('resource.hint.max_per_team')).toMatchObject({ value: null, undecided: false });
});

test.each([
  [{ bet_limit_percent: 101 }],
  [{ round1_penalty: -1 }],
  [{ round1_penalty: 1.5 }],
  [{ round1_penalty: null }],
  [{ 'card.impact_player.multiplier': 0.5 }],
  [{ language_ids: [] }],
  [{ language_ids: [1] }],
  [{ nonsense: 1 }],
  [{ team_size_min: 5 }],
])('refuses %j and changes nothing', async (bad) => {
  const before = await list();
  const res = await patch({ min_bet: 100, ...bad });
  expect(res.status).toBe(400);
  expect(await list()).toEqual(before);
});

test('a setting locks when the round that uses it starts', async () => {
  await begin('round1');
  expect((await get('round1_penalty')).locked).toBe(true);
  expect((await get('duration.round1')).locked).toBe(true);
  expect((await get('buckets_per_team')).locked).toBe(false);
  expect((await get('duration.round2')).locked).toBe(false);
  const res = await patch({ round1_penalty: 100_000 });
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('setting_locked');
  expect((await patch({ buckets_per_team: 2 })).status).toBe(200);
});

test('team size and starting purse lock with registration', async () => {
  expect((await get('team_size_max')).locked).toBe(false);
  await pool.query('update competition_settings set registration_locked_at = now()');
  expect((await get('team_size_max')).locked).toBe(true);
  expect((await patch({ starting_purse: 1 })).body.error.code).toBe('setting_locked');
});

test('the round overview shows status, extra time, members and the judging queue', async () => {
  const overview = async () => RoundsOverview.parse((await call('organiser', '/admin/rounds')).body);
  expect((await overview()).rounds.map((round) => round.status)).toEqual(Array(5).fill('pending'));
  await call('organiser', '/admin/rounds/round1/start', 'POST');
  await call('organiser', '/admin/rounds/round1/extra-time', 'POST', { memberId, seconds: 60 });
  const now = await overview();
  expect(now.rounds[0]).toMatchObject({ code: 'round1', status: 'running' });
  expect(now.extraTime).toEqual([{ round: 'round1', member: `se-${run} · member`, seconds: 60 }]);
  expect(now.members).toContainEqual({ id: memberId, label: `se-${run} · member` });
  expect(now.queue).toEqual({ waiting: 0, failed: 0 });
});
