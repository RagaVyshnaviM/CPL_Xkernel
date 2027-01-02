import type { Server as HttpServer } from 'node:http';
import { SOCKET_PATH, type Topic } from '@cpl/shared';
import { Server } from 'socket.io';
import { authenticate } from '../auth/guards.ts';
import { onCommit, type Tx } from '../db/tx.ts';
import { HttpError } from '../errors.ts';

export type Room = 'public' | 'organisers' | `team:${string}`;

let io: Server | undefined;

/** The server picks each socket's rooms from the database. A browser cannot ask to join one. */
export function attachRealtime(server: HttpServer): Server {
  io = new Server(server, { path: SOCKET_PATH, serveClient: false });

  io.use(async (socket, next) => {
    try {
      const ctx = await authenticate(socket.handshake.auth.token as unknown);
      await socket.join('public');
      await socket.join(`user:${ctx.userId}`);
      if (ctx.teamId) await socket.join(`team:${ctx.teamId}`);
      if (ctx.role !== 'participant') await socket.join('organisers');
      next();
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      next(new Error(error instanceof HttpError ? error.message : 'Something went wrong'));
    }
  });

  return io;
}

/** Tells a room that something changed, once the transaction is saved. Carries no private data. */
export function notify(tx: Tx, room: Room, topic: Topic): void {
  // Organisers receive everything. A socket in both rooms still gets one message.
  onCommit(tx, () => io?.to([room, 'organisers']).emit('changed', { topic }));
}

/** Closes a disabled person's live connections, once the transaction is saved. */
export function disconnectUser(tx: Tx, userId: string): void {
  onCommit(tx, () => io?.in(`user:${userId}`).disconnectSockets(true));
}
