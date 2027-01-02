import pg from 'pg';

/** Runs SQL on the LOCAL database, for setting up and cleaning up browser tests. */
export async function sql(...statements: string[]): Promise<void> {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  for (const statement of statements) await db.query(statement);
  await db.end();
}

export const resetRounds = () =>
  sql(
    'delete from extra_time',
    `update rounds set status = 'pending', started_at = null, ends_at = null, remaining_ms = null, closed_at = null`,
  );
