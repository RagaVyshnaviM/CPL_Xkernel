import { SettingsChange } from '@cpl/shared';
import { Router } from 'express';
import { requireOrganiser } from '../../auth/guards.ts';
import { withTx } from '../../db/tx.ts';
import { listSettings, updateSettings } from './service.ts';

export const settingsRouter = Router();

settingsRouter.get('/admin/settings', requireOrganiser, async (_req, res) => {
  res.json(await withTx(listSettings));
});

settingsRouter.patch('/admin/settings', requireOrganiser, async (req, res) => {
  const { changes } = SettingsChange.parse(req.body);
  await withTx((tx) => updateSettings(tx, changes, req.ctx!.userId));
  res.json({ ok: true });
});
