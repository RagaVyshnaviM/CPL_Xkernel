import { execSync } from 'node:child_process';
import { loginEmail, type Role } from '@cpl/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { withTx, type Tx } from '../db/tx.ts';

export interface NewAccount {
  loginCode: string;
  password: string;
  name: string;
  role: Role;
  teamId?: string;
  isTeamAdmin?: boolean;
}

/** An admin client for the local database only, with the keys `supabase status` reports. */
export function localAdmin() {
  const output = execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const env: Record<string, string> = Object.fromEntries(
    [...output.matchAll(/^(\w+)="(.*)"\r?$/gm)].map((match) => [match[1]!, match[2]!]),
  );
  const admin = createClient(env.API_URL!, env.SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return { admin, env };
}

/**
 * Creates the login and its rows. If the rows fail, the login is removed again.
 * `also` runs in the same transaction, for the audit entry.
 */
export async function createAccount(
  admin: SupabaseClient,
  account: NewAccount,
  also?: (tx: Tx, userId: string) => Promise<void>,
): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email: loginEmail(account.loginCode),
    password: account.password,
    email_confirm: true,
  });
  if (error) throw error;
  const id = data.user.id;

  try {
    await withTx(async (tx) => {
      await tx.query('insert into users (id, role, login_code, display_name) values ($1, $2, $3, $4)', [
        id,
        account.role,
        account.loginCode.trim().toLowerCase(),
        account.name,
      ]);
      if (account.teamId) {
        await tx.query('insert into team_members (team_id, user_id, is_team_admin) values ($1, $2, $3)', [
          account.teamId,
          id,
          account.isTeamAdmin ?? false,
        ]);
      }
      await also?.(tx, id);
    });
  } catch (cause) {
    await admin.auth.admin.deleteUser(id);
    throw cause;
  }
  return id;
}
