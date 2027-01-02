import { SOCKET_PATH, type Topic } from '@cpl/shared';
import { useEffect, useSyncExternalStore } from 'react';
import { io } from 'socket.io-client';
import { keepConnected } from './keepConnected.ts';
import { supabase } from './supabase.ts';

// One connection for the whole app. The token is read again on every reconnect, so it is never stale.
const socket = io({
  path: SOCKET_PATH,
  autoConnect: false,
  auth: (send) => {
    void supabase.auth.getSession().then(({ data }) => send({ token: data.session?.access_token }));
  },
});
keepConnected(socket);

supabase.auth.onAuthStateChange((event, session) => {
  // A different person may sign in next, so drop the old rooms.
  if (event === 'SIGNED_OUT') socket.disconnect();
  else if (session && !socket.active) socket.connect();
});

function watchConnection(changed: () => void) {
  socket.on('connect', changed).on('disconnect', changed);
  return () => {
    socket.off('connect', changed).off('disconnect', changed);
  };
}

/**
 * Calls `refetch` now, after every reconnect, and whenever `topic` changes.
 * Returns whether the live connection is up. `refetch` must be stable (useCallback).
 */
export function useLive(topic: Topic, refetch: () => void): boolean {
  useEffect(() => {
    const onChanged = (message: { topic: Topic }) => {
      if (message.topic === topic) refetch();
    };
    socket.on('connect', refetch).on('changed', onChanged);
    refetch();
    return () => {
      socket.off('connect', refetch).off('changed', onChanged);
    };
  }, [topic, refetch]);

  return useSyncExternalStore(watchConnection, () => socket.connected);
}
