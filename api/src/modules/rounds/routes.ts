import { CloseRound, ExtraTime, RoundCode } from '@cpl/shared';
import { Router, type Request } from 'express';
import { requireOrganiser, requireUser } from '../../auth/guards.ts';
import { withTx, type Tx } from '../../db/tx.ts';
import * as rounds from './service.ts';

export const roundsRouter = Router();

roundsRouter.get('/state', requireUser, async (req, res) => {
  res.json(await rounds.getState(req.ctx!.memberId));
});

roundsRouter.get('/admin/rounds', requireOrganiser, async (_req, res) => {
  res.json(await withTx(rounds.overview));
});

roundsRouter.get('/admin/rounds/:code/readiness', requireOrganiser, async (req, res) => {
  const code = RoundCode.parse(req.params.code);
  res.json(await withTx((tx) => rounds.readiness(tx, code)));
});

type Action = (tx: Tx, code: RoundCode, actorId: string, req: Request) => Promise<void>;

const actions: Record<string, Action> = {
  start: (tx, code, actor) => rounds.start(tx, code, actor),
  pause: (tx, code, actor) => rounds.pause(tx, code, actor),
  resume: (tx, code, actor) => rounds.resume(tx, code, actor),
  close: (tx, code, actor, req) =>
    rounds.close(tx, code, actor, CloseRound.parse(req.body ?? {}).confirmJudgeErrors),
  'extra-time': (tx, code, actor, req) => rounds.grantExtraTime(tx, code, actor, ExtraTime.parse(req.body)),
};

for (const [name, action] of Object.entries(actions)) {
  roundsRouter.post(`/admin/rounds/:code/${name}`, requireOrganiser, async (req, res) => {
    const code = RoundCode.parse(req.params.code);
    await withTx((tx) => action(tx, code, req.ctx!.userId, req));
    res.json({ ok: true });
  });
}
