import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { keepConnected } from './keepConnected.ts';

function fakeSocket(active: boolean) {
  const handlers: Record<string, () => void> = {};
  const socket = {
    active,
    connect: vi.fn(),
    on: (event: string, handler: () => void) => (handlers[event] = handler),
  };
  keepConnected(socket);
  return { socket, emit: (event: string) => handlers[event]!() };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test('reconnects when the server closed the connection', () => {
  const { socket, emit } = fakeSocket(false);
  emit('disconnect');
  vi.runAllTimers();
  expect(socket.connect).toHaveBeenCalledTimes(1);
});

test('retries when the server refused the connection', () => {
  const { socket, emit } = fakeSocket(false);
  emit('connect_error');
  vi.runAllTimers();
  expect(socket.connect).toHaveBeenCalledTimes(1);
});

test('leaves a dropped network to Socket.IO', () => {
  const { socket, emit } = fakeSocket(true);
  emit('disconnect');
  emit('connect_error');
  vi.runAllTimers();
  expect(socket.connect).not.toHaveBeenCalled();
});
