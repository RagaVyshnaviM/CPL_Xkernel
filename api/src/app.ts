import type { ApiError, Health } from '@cpl/shared';
import express, { type ErrorRequestHandler } from 'express';
import { meRouter } from './auth/me.ts';
import { HttpError } from './errors.ts';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const known = error instanceof HttpError;
  if (!known) console.error(error);
  res.status(known ? error.status : 500).json({
    error: known
      ? { code: error.code, message: error.message }
      : { code: 'internal', message: 'Something went wrong' },
  } satisfies ApiError);
};

export function createApp() {
  const app = express();

  // No login: the web page and the host use this to see that the API is up.
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true } satisfies Health);
  });

  app.use('/api', meRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Not found' } } satisfies ApiError);
  });
  app.use(errorHandler);

  return app;
}
