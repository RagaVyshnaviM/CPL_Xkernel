interface Reconnectable {
  readonly active: boolean;
  connect(): unknown;
  on(event: 'disconnect' | 'connect_error', handler: () => void): unknown;
}

/**
 * Socket.IO retries a dropped network by itself. It gives up when the server refuses or closes
 * the connection (for example during a restart), so those two cases are retried here.
 */
export function keepConnected(socket: Reconnectable): void {
  const later = () => {
    if (!socket.active) setTimeout(() => socket.connect(), 3000);
  };
  socket.on('disconnect', later);
  socket.on('connect_error', later);
}
