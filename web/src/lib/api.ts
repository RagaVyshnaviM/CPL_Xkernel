import { ApiError } from '@cpl/shared';
import { supabase } from './supabase.ts';

/** Calls an API route as the signed-in user. Throws with the API's own message. */
async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${data.session?.access_token}` },
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return body;
  const parsed = ApiError.safeParse(body);
  throw new Error(parsed.success ? parsed.data.error.message : 'The server is not reachable');
}

export const apiGet = (path: string) => call(path);
export const apiPost = (path: string, body: object) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
