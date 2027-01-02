import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { type Request, type Response } from 'express';
import { afterAll, expect, test } from 'vitest';
import { readBody } from '../src/app.ts';
import { pool } from '../src/db/pool.ts';
import { withTx } from '../src/db/tx.ts';

afterAll(() => pool.end());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('a request counts as received when its body has arrived, not its headers', async () => {
  const app = express();
  app.post('/t', readBody, (req: Request, res: Response) => res.json({ age: performance.now() - req.receivedAt }));
  const server = app.listen(0);
  try {
    const age = await new Promise<number>((resolve, reject) => {
      const req = request(
        { port: (server.address() as AddressInfo).port, path: '/t', method: 'POST', headers: { 'content-type': 'application/json' } },
        (res) => {
          let text = '';
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () => resolve((JSON.parse(text) as { age: number }).age));
        },
      );
      req.on('error', reject);
      req.write('{"late":');
      setTimeout(() => req.end('true}'), 600);
    });
    expect(age).toBeLessThan(300);
  } finally {
    server.close();
  }
});

test('the database connection gives up instead of waiting for ever', async () => {
  const show = async (name: string) => (await pool.query(`show ${name}`)).rows[0][name] as string;
  expect(await show('lock_timeout')).toBe('10s');
  expect(await show('idle_in_transaction_session_timeout')).toBe('15s');
  expect(pool.options.connectionTimeoutMillis).toBe(10_000);
});

test('a transaction the database kills fails without crashing the API', async () => {
  await expect(
    withTx(async (tx) => {
      await tx.query(`set local idle_in_transaction_session_timeout = '100ms'`);
      await sleep(500);
      await tx.query('select 1');
    }),
  ).rejects.toThrow();
  expect((await pool.query('select 1')).rowCount).toBe(1);
});
