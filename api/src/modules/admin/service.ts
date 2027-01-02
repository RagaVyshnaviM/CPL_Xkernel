import type { AuditLog, Organisers } from '@cpl/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAccount } from '../../auth/accounts.ts';
import { newPassword } from '../../auth/password.ts';
import { audit } from '../../db/audit.ts';
import { pool } from '../../db/pool.ts';
import { withTx } from '../../db/tx.ts';
import { HttpError } from '../../errors.ts';
import { disconnectUser } from '../../realtime/io.ts';

/** Newest first, 100 at a time; `before` is the id of the oldest entry already shown. */
export async function auditLog(before: number | undefined): Promise<AuditLog> {
  const { rows } = await pool.query<AuditLog[number] & { id: string; createdAt: Date }>(
    `select l.id, l.created_at as "createdAt", l.action, l.entity, l.before, l.after, l.reason,
            a.display_name || ' (' || a.login_code || ')' as actor,
            coalesce(u.display_name, m.display_name, l.entity_id) as target
       from audit_logs l
       left join users a on a.id = l.actor_id
       left join users u on l.entity = 'user' and u.id::text = l.entity_id
       left join lateral (
         select users.display_name from team_members join users on users.id = team_members.user_id
          where l.entity = 'team_member' and team_members.id::text = l.entity_id
       ) m on true
      where $1::bigint is null or l.id < $1
      order by l.id desc limit 100`,
    [before ?? null],
  );
  return rows.map((row) => ({ ...row, id: Number(row.id), createdAt: row.createdAt.toISOString() }));
}

export async function listOrganisers(): Promise<Organisers> {
  const { rows } = await pool.query<Organisers[number]>(
    `select id, login_code as "loginCode", display_name as name, role, disabled_at is not null as disabled
       from users where role <> 'participant' order by login_code`,
  );
  return rows;
}

export async function createOrganiser(
  admin: SupabaseClient,
  { loginCode, name }: { loginCode: string; name: string },
  actorId: string,
): Promise<{ password: string }> {
  const code = loginCode.toLowerCase();
  const taken = () => new HttpError(409, 'login_taken', `The login code ${code} is already in use`);
  if ((await pool.query('select 1 from users where login_code = $1', [code])).rowCount) throw taken();

  const password = newPassword();
  const account = { loginCode: code, name, password, role: 'organiser' as const };
  await createAccount(admin, account, (tx, id) =>
    audit(tx, { actorId, action: 'organiser.create', entity: 'user', entityId: id, after: { loginCode: code, name } }),
  ).catch((error: { code?: string }) => {
    throw error.code === 'email_exists' ? taken() : error;
  });
  return { password };
}

/** Disabling works at once: every request reads the flag, and live connections are closed. */
export async function setDisabled(id: string, disabled: boolean, actorId: string): Promise<void> {
  await withTx(async (tx) => {
    // Only organisers: a Super Admin cannot lock everyone out, and members are handled by team management.
    const { rows } = await tx.query<{ was: boolean }>(
      `select disabled_at is not null as was from users where id = $1 and role = 'organiser' for update`,
      [id],
    );
    if (!rows[0]) throw new HttpError(404, 'not_found', 'No such organiser');
    if (rows[0].was === disabled) return;
    await tx.query('update users set disabled_at = case when $2 then now() end where id = $1', [id, disabled]);
    await audit(tx, {
      actorId,
      action: disabled ? 'organiser.disable' : 'organiser.enable',
      entity: 'user',
      entityId: id,
      before: { disabled: !disabled },
      after: { disabled },
    });
    if (disabled) disconnectUser(tx, id);
  });
}
