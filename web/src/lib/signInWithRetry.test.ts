import { expect, test, vi } from 'vitest';
import { signInWithRetry } from './signInWithRetry.ts';

const limited = { error: { status: 429 } };
const ok = { error: null };
const noSleep = () => Promise.resolve();

test('tries again while there are too many attempts', async () => {
  const attempt = vi.fn().mockResolvedValueOnce(limited).mockResolvedValueOnce(limited).mockResolvedValue(ok);
  const onWait = vi.fn();
  expect(await signInWithRetry(attempt, onWait, noSleep)).toBe(ok);
  expect(attempt).toHaveBeenCalledTimes(3);
  expect(onWait).toHaveBeenCalledTimes(2);
});

test('does not retry a wrong password', async () => {
  const wrong = { error: { status: 400 } };
  const attempt = vi.fn().mockResolvedValue(wrong);
  expect(await signInWithRetry(attempt, vi.fn(), noSleep)).toBe(wrong);
  expect(attempt).toHaveBeenCalledTimes(1);
});

test('keeps trying for at least five minutes, then gives up', async () => {
  let waited = 0;
  const attempt = vi.fn().mockResolvedValue(limited);
  const result = await signInWithRetry(attempt, vi.fn(), async (ms) => void (waited += ms));
  expect(result).toBe(limited);
  expect(waited).toBeGreaterThanOrEqual(5 * 60_000);
});
