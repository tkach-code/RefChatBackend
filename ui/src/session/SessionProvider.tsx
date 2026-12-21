import { useCallback, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchCurrentUser, signOut as signOutRequest } from '@/api/auth';
import type { OwnUser } from '@/api/types';
import { SESSION_KEY } from './queryClient';
import { SessionContext, type Session, type SessionStatus } from './sessionContext';

/** Loads the session once (GET /currentuser) and keeps it in the query cache under SESSION_KEY. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: SESSION_KEY,
    queryFn: ({ signal }) => fetchCurrentUser(signal),
    staleTime: Infinity
  });

  const setUser = useCallback((user: OwnUser) => queryClient.setQueryData(SESSION_KEY, user), [queryClient]);

  const signOut = useCallback(async () => {
    try {
      await signOutRequest();
    } finally {
      // Signed out first, through the session query the app is subscribed to (clear() would drop it and
      // leave the app showing the old user); then nothing else of theirs stays in memory (design.md, 8).
      queryClient.setQueryData(SESSION_KEY, null);
      const others = { predicate: (query: { queryKey: readonly unknown[] }) => query.queryKey[0] !== SESSION_KEY[0] };
      await queryClient.cancelQueries(others);
      queryClient.removeQueries(others);
      queryClient.getMutationCache().clear();
    }
  }, [queryClient]);

  const { refetch } = query;
  const retry = useCallback(() => void refetch(), [refetch]);

  const value = useMemo<Session>(() => {
    const status: SessionStatus = query.isPending ? 'loading' : query.isError ? 'error' : query.data ? 'signedIn' : 'signedOut';
    return { status, user: query.data ?? null, error: query.error, setUser, signOut, retry };
  }, [query.isPending, query.isError, query.data, query.error, setUser, signOut, retry]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
