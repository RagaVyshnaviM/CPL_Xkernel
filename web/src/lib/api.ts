import { ApiError } from '@cpl/shared';
import { supabase } from './supabase.ts';

/** GET an API route as the signed-in user. Throws with the API's own message. */
export async function apiGet(path: string): Promise<unknown> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${data.session?.access_token}` } });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return body;
  const parsed = ApiError.safeParse(body);
  throw new Error(parsed.success ? parsed.data.error.message : 'The server is not reachable');
}
