import type { ApiError, Health } from '@cpl/shared';
import express from 'express';

export function createApp() {
  const app = express();

  // No login: the web page and the host use this to see that the API is up.
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true } satisfies Health);
  });

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Not found' } } satisfies ApiError);
  });

  return app;
}
