import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { config } from '@/config';
import { ONLINE_KEY } from '@/people/peopleKeys';
import { useSession } from '@/session/sessionContext';
import { RealtimeContext, type ConnectionStatus, type Realtime } from './realtimeContext';

/**
 * One Socket.IO connection to the gateway while a user is signed in (doc/06-realtime-sockets.md). The
 * session cookie authenticates it (withCredentials); `setup` counts the user as online. Socket.IO
 * reconnects by itself; screens refetch what they show when it does.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const userId = user?._id ?? null;
  const [realtime, setRealtime] = useState<Realtime>({ socket: null, status: 'connecting' });

  useEffect(() => {
    if (!userId) {
      return;
    }
    const socket = io(config.gatewayUrl, { withCredentials: true });
    const update = (status: ConnectionStatus) => setRealtime({ socket, status });
    update('connecting');
    let connectedOnce = false;
    socket.on('connect', () => {
      if (connectedOnce) {
        // Events sent while the connection was down are lost: reload what the screens show.
        void queryClient.invalidateQueries({
          predicate: (query) => query.queryKey[0] !== 'session' && query.queryKey[0] !== ONLINE_KEY[0]
        });
      }
      connectedOnce = true;
      socket.emit('setup', {});
      update('connected');
    });
    // Who is online, kept from the first list on (screens may not be listening yet when it comes).
    socket.on('user online', (ids: unknown) => {
      queryClient.setQueryData(ONLINE_KEY, Array.isArray(ids) ? ids.map(String) : []);
    });
    socket.on('disconnect', () => update(connectedOnce ? 'reconnecting' : 'connecting'));
    socket.on('connect_error', () => update(connectedOnce ? 'reconnecting' : 'connecting'));
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      setRealtime({ socket: null, status: 'connecting' });
    };
  }, [userId, queryClient]);

  return <RealtimeContext.Provider value={realtime}>{children}</RealtimeContext.Provider>;
}
