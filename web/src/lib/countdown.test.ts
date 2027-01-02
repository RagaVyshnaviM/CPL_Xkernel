import { expect, test } from 'vitest';
import { formatClock, timeLeft } from './countdown.ts';

test('counts down only while running, and never below zero', () => {
  expect(timeLeft({ status: 'running', timeLeftMs: 5000 }, 2000)).toBe(3000);
  expect(timeLeft({ status: 'running', timeLeftMs: 5000 }, 9000)).toBe(0);
  expect(timeLeft({ status: 'paused', timeLeftMs: 5000 }, 2000)).toBe(5000);
});

test.each([
  [0, '0:00'],
  [1, '0:01'],
  [61_000, '1:01'],
  [2_100_000, '35:00'],
  [3_600_000, '1:00:00'],
])('%i ms reads %s', (ms, text) => {
  expect(formatClock(ms)).toBe(text);
});
