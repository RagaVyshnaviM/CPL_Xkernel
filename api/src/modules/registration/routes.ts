import { ImportFile } from '@cpl/shared';
import { Router } from 'express';
import { adminClient } from '../../auth/admin.ts';
import { requireOrganiser } from '../../auth/guards.ts';
import { importTeams } from './service.ts';

export const registrationRouter = Router();

registrationRouter.post('/admin/import', requireOrganiser, async (req, res) => {
  const { csv } = ImportFile.parse(req.body);
  res.json(await importTeams(adminClient(), csv, req.ctx!.userId));
});
