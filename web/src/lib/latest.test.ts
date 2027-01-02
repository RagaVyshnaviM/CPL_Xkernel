import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { latestOnly } from './latest.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('a reply that arrives after a newer one is ignored', async () => {
  const replies: ((value: string) => void)[] = [];
  const apply = vi.fn();
  const load = latestOnly(() => new Promise<string>((resolve) => replies.push(resolve)), apply);
  load();
  load();
  replies[1]!('running');
  replies[0]!('paused');
  await vi.runAllTimersAsync();
  expect(apply.mock.calls).toEqual([['running']]);
});

test('a failed fetch is tried again', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('running');
  const apply = vi.fn();
  latestOnly(fetcher, apply)();
  await vi.advanceTimersByTimeAsync(5000);
  expect(apply).toHaveBeenCalledWith('running');
});
