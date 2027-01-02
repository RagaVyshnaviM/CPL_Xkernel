import { ApiError } from '@cpl/shared';
import { supabase } from './supabase.ts';

export class ApiFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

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
  if (parsed.success) throw new ApiFailure(parsed.data.error.code, parsed.data.error.message);
  throw new ApiFailure('unreachable', 'The server is not reachable');
}

export const apiGet = (path: string) => call(path);
const send = (method: string) => (path: string, body: object) =>
  call(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export const apiPost = send('POST');
export const apiPatch = send('PATCH');
