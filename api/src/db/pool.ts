import pg from 'pg';
import { config } from '../config.ts';

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  // Nothing may wait for ever: one stuck transaction must not freeze the whole event.
  connectionTimeoutMillis: 10_000,
  lock_timeout: 10_000,
  idle_in_transaction_session_timeout: 15_000,
});

// Without this, a dropped idle connection would crash the API.
pool.on('error', (error) => console.error('Database connection lost', error));
