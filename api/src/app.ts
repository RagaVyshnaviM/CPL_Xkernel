import type { ApiError, Health } from '@cpl/shared';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { z, ZodError } from 'zod';
import { meRouter } from './auth/me.ts';
import { HttpError } from './errors.ts';
import { adminRouter } from './modules/admin/routes.ts';
import { registrationRouter } from './modules/registration/routes.ts';
import { roundsRouter } from './modules/rounds/routes.ts';
import { settingsRouter } from './modules/settings/routes.ts';

/** Turns anything thrown into `{ error: { code, message } }` (SPEC section 9). */
function known(error: unknown): HttpError | undefined {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) return new HttpError(400, 'invalid_input', z.prettifyError(error));
  // express.json() reports a bad or oversized body with a 4xx status of its own.
  const status = (error as { status?: number } | null)?.status;
  if (status && status >= 400 && status < 500) return new HttpError(status, 'invalid_input', 'The request was not valid');
  return undefined;
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const expected = known(error);
  if (!expected) console.error(error);
  const { status, code, message } = expected ?? new HttpError(500, 'internal', 'Something went wrong');
  res.status(status).json({ error: { code, message } } satisfies ApiError);
};

// The time is taken after the body has arrived. Stamping on the headers would let someone send
// them before a deadline and the code long after it.
export const readBody: RequestHandler[] = [
  express.json(), // default limit 100 kB, enough for any submission
  (req, _res, next) => {
    req.receivedAt = performance.now();
    next();
  },
];

export function createApp() {
  const app = express();

  // No login: the web page and the host use this to see that the API is up.
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true } satisfies Health);
  });

  app.use(readBody);
  app.use('/api', meRouter);
  app.use('/api', roundsRouter);
  app.use('/api', registrationRouter);
  app.use('/api', settingsRouter);
  app.use('/api', adminRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Not found' } } satisfies ApiError);
  });
  app.use(errorHandler);

  return app;
}
