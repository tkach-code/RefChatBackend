import { createContext, useContext, useEffect, useRef } from 'react';
import type { Socket } from 'socket.io-client';

/** connecting: first connection; connected; reconnecting: the connection was lost and is being retried. */
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export interface Realtime {
  socket: Socket | null;
  status: ConnectionStatus;
}

/** Data read this long before the first connection could have missed an event: it is read again. */
export const FIRST_CONNECT_GRACE_MS = 1000;

export const RealtimeContext = createContext<Realtime>({ socket: null, status: 'connecting' });

export function useRealtime(): Realtime {
  return useContext(RealtimeContext);
}

/** Calls `handler` for each `event` from the server while the component is mounted. */
export function useSocketEvent<Args extends unknown[]>(event: string, handler: (...args: Args) => void): void {
  const { socket } = useRealtime();
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });
  useEffect(() => {
    if (!socket) {
      return;
    }
    const listener = (...args: unknown[]) => handlerRef.current(...(args as Args));
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [socket, event]);
}
