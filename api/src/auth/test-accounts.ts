// Test logins for local development: `npm run accounts`. Running it again changes nothing.
import { config } from '../config.ts';
import { pool } from '../db/pool.ts';
import { createAccount, localAdmin, type NewAccount } from './accounts.ts';

const password = 'cpl-local-test';

// These passwords are public, so the accounts must never exist on a hosted database.
for (const url of [config.databaseUrl, config.supabaseUrl]) {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    throw new Error('Test accounts are only for the local database');
  }
}

const { admin } = localAdmin();

async function add(account: Omit<NewAccount, 'password'>) {
  const { rowCount } = await pool.query('select 1 from users where login_code = $1', [account.loginCode]);
  if (!rowCount) await createAccount(admin, { ...account, password });
  console.log(`${account.loginCode.padEnd(12)} ${account.name}`);
}

await add({ loginCode: 'superadmin', name: 'Test Super Admin', role: 'super_admin' });
await add({ loginCode: 'organiser', name: 'Test Organiser', role: 'organiser' });

for (const team of ['T01', 'T02']) {
  const { rows } = await pool.query<{ id: string }>(
    `insert into teams (code, name) values ($1, $2)
     on conflict (code) do update set code = excluded.code returning id`,
    [team, `Test Team ${team}`],
  );
  for (const n of [1, 2, 3]) {
    await add({
      loginCode: `${team.toLowerCase()}-${n}`,
      name: `${team} member ${n}`,
      role: 'participant',
      teamId: rows[0]!.id,
      isTeamAdmin: n === 1,
    });
  }
}

console.log(`\nPassword for all of them: ${password}`);
await pool.end();
