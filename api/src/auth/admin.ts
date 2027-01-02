import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { localAdmin } from './accounts.ts';

let admin: SupabaseClient | undefined;

/** The Supabase client that may create and change logins. Its key never leaves the server. */
export function adminClient(): SupabaseClient {
  if (admin) return admin;
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, NODE_ENV } = process.env;
  if (url && key) return (admin = createClient(url, key, { auth: { persistSession: false } }));
  // Only a purely local setup may ask the local CLI for its key.
  if (url || key || NODE_ENV === 'production') throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY must both be set');
  return (admin = localAdmin().admin);
}
