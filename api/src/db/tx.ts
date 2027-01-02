import type pg from 'pg';
import { pool } from './pool.ts';

export type Tx = pg.PoolClient;

const afterCommit = new WeakMap<Tx, (() => void)[]>();

/** Runs `send` only if this transaction is saved. */
export function onCommit(tx: Tx, send: () => void): void {
  const queue = afterCommit.get(tx);
  if (!queue) throw new Error('Not inside withTx');
  queue.push(send);
}

/** Every write happens inside this: all of it is saved, or none of it. */
export async function withTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await pool.connect();
  const queue: (() => void)[] = [];
  afterCommit.set(tx, queue);
  let broken = false;
  let result: T;
  // The database may end the connection (a timeout). The next query then fails; without this
  // listener the event itself would crash the API.
  const lost = () => (broken = true);
  tx.on('error', lost);
  try {
    await tx.query('begin');
    result = await fn(tx);
    await tx.query('commit');
  } catch (error) {
    // A connection that cannot even roll back is thrown away, not returned to the pool.
    await tx.query('rollback').catch(() => (broken = true));
    throw error;
  } finally {
    afterCommit.delete(tx);
    tx.off('error', lost);
    tx.release(broken);
  }
  for (const send of queue) send();
  return result;
}
