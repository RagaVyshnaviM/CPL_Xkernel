import type { Role } from '@cpl/shared';
import { createClient, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { RequestHandler } from 'express';
import { config } from '../config.ts';
import { pool } from '../db/pool.ts';
import { HttpError } from '../errors.ts';

export interface Ctx {
  userId: string;
  role: Role;
  memberId?: string;
  teamId?: string;
  isTeamAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      ctx?: Ctx;
      receivedAt: number; // performance.now() when the request arrived
    }
  }
}

const supabase = createClient(config.supabaseUrl, config.supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const notSignedIn = () => new HttpError(401, 'unauthenticated', 'Sign in again');

/** The user id inside a valid, unexpired login token. */
async function verifyToken(token: string): Promise<string> {
  try {
    const { data, error } = await supabase.auth.getClaims(token);
    if (error) throw error;
    if (!data) throw notSignedIn();
    return data.claims.sub;
  } catch (error) {
    // Trouble at Supabase is our fault, not a bad login. Anything else means the token is no good.
    if (
      isAuthRetryableFetchError(error) ||
      (isAuthError(error) && (error.status === 429 || error.name === 'AuthUnknownError'))
    )
      throw error;
    throw notSignedIn();
  }
}

// Read from the database on every request, so disabling an account works at once.
export async function authenticate(token: unknown): Promise<Ctx> {
  if (typeof token !== 'string' || !token) throw notSignedIn();
  const userId = await verifyToken(token);

  const { rows } = await pool.query<{
    role: Role;
    disabled_at: Date | null;
    member_id: string | null;
    team_id: string | null;
    is_team_admin: boolean | null;
  }>(
    `select u.role, u.disabled_at, m.id as member_id, m.team_id, m.is_team_admin
       from users u left join team_members m on m.user_id = u.id
      where u.id = $1`,
    [userId],
  );
  const user = rows[0];
  if (!user) throw notSignedIn();
  if (user.disabled_at) throw new HttpError(403, 'account_disabled', 'This account is disabled');

  return {
    userId,
    role: user.role,
    memberId: user.member_id ?? undefined,
    teamId: user.team_id ?? undefined,
    isTeamAdmin: user.is_team_admin ?? false,
  };
}

function guard(allows: (ctx: Ctx) => boolean): RequestHandler {
  return async (req, _res, next) => {
    const ctx = await authenticate(req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]);
    if (!allows(ctx)) throw new HttpError(403, 'forbidden', 'You are not allowed to do this');
    req.ctx = ctx;
    next();
  };
}

export const requireUser = guard(() => true);
export const requireTeamAdmin = guard((ctx) => ctx.role === 'participant' && ctx.isTeamAdmin);
export const requireOrganiser = guard((ctx) => ctx.role === 'organiser' || ctx.role === 'super_admin');
export const requireSuperAdmin = guard((ctx) => ctx.role === 'super_admin');
