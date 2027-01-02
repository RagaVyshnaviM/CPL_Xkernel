import type { Me } from '@cpl/shared';
import { Router } from 'express';
import { pool } from '../db/pool.ts';
import { requireUser } from './guards.ts';

export const meRouter = Router();

meRouter.get('/me', requireUser, async (req, res) => {
  const ctx = req.ctx!;
  const { rows } = await pool.query<{ login_code: string; display_name: string; code: string | null; name: string | null }>(
    `select u.login_code, u.display_name, t.code, t.name
       from users u
       left join team_members m on m.user_id = u.id
       left join teams t on t.id = m.team_id
      where u.id = $1`,
    [ctx.userId],
  );
  const row = rows[0]!;
  res.json({
    userId: ctx.userId,
    role: ctx.role,
    loginCode: row.login_code,
    name: row.display_name,
    memberId: ctx.memberId ?? null,
    isTeamAdmin: ctx.isTeamAdmin,
    team: ctx.teamId ? { id: ctx.teamId, code: row.code!, name: row.name! } : null,
  } satisfies Me);
});
