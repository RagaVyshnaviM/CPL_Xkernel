import pg from 'pg';
import { expect, test } from 'vitest';

// The default address of the local Supabase database (`npx supabase start`).
const url = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

test('the migrations create 30 tables, all with row security on', async () => {
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    const { rows } = await db.query<{ tables: number; secured: number }>(
      `select count(*)::int as tables, (count(*) filter (where rowsecurity))::int as secured
         from pg_tables where schemaname = 'public'`,
    );
    expect(rows[0]).toEqual({ tables: 30, secured: 30 });
  } finally {
    await db.end();
  }
});
