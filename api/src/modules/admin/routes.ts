import { NewOrganiser, OrganiserChange } from '@cpl/shared';
import { Router } from 'express';
import { z } from 'zod';
import { adminClient } from '../../auth/admin.ts';
import { requireOrganiser, requireSuperAdmin } from '../../auth/guards.ts';
import * as service from './service.ts';

export const adminRouter = Router();

adminRouter.get('/admin/audit', requireOrganiser, async (req, res) => {
  const before = z.coerce.number().int().positive().optional().parse(req.query.before);
  res.json(await service.auditLog(before));
});

adminRouter.get('/admin/organisers', requireSuperAdmin, async (_req, res) => {
  res.json(await service.listOrganisers());
});

adminRouter.post('/admin/organisers', requireSuperAdmin, async (req, res) => {
  res.json(await service.createOrganiser(adminClient(), NewOrganiser.parse(req.body), req.ctx!.userId));
});

adminRouter.patch('/admin/organisers/:id', requireSuperAdmin, async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  await service.setDisabled(id, OrganiserChange.parse(req.body).disabled, req.ctx!.userId);
  res.json({ ok: true });
});
