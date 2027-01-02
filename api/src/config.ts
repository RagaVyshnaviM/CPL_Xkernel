// The defaults are what `npx supabase start` uses on every laptop. They are public, not secrets.
// In production every value must be set, so a missing one can never fall back to a local one.
function setting(name: string, local: string): string {
  const value = process.env[name];
  if (value) return value;
  if (process.env.NODE_ENV === 'production') throw new Error(`${name} is not set`);
  return local;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: setting('DATABASE_URL', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'),
  supabaseUrl: setting('SUPABASE_URL', 'http://127.0.0.1:54321'),
  supabaseKey: setting('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH'),
};
