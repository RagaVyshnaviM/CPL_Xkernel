import type { AddressInfo } from 'node:net';
import { Health } from '@cpl/shared';
import { expect, test } from 'vitest';
import { createApp } from '../src/app.ts';

async function get(path: string) {
  const server = createApp().listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://localhost:${port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('GET /api/health answers with the shared shape', async () => {
  const res = await get('/api/health');
  expect(res.status).toBe(200);
  expect(Health.parse(res.body)).toEqual({ ok: true });
});

test('unknown routes use the shared error format', async () => {
  const res = await get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ error: { code: 'not_found', message: 'Not found' } });
});
