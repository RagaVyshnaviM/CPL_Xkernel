import pg from 'pg';
import { config } from '../config.ts';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

// Without this, a dropped idle connection would crash the API.
pool.on('error', (error) => console.error('Database connection lost', error));
