import { createContext, useContext } from 'react';
import type { OwnUser } from '@/api/types';

export type SessionStatus = 'loading' | 'signedIn' | 'signedOut' | 'error';

export interface Session {
  status: SessionStatus;
  /** The signed-in user; null unless status is signedIn. */
  user: OwnUser | null;
  error: unknown;
  /** Sets the user after signing in or up, without asking the API again. */
  setUser: (user: OwnUser) => void;
  signOut: () => Promise<void>;
  retry: () => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return session;
}

/** The signed-in user, for components under RequireAuth. */
export function useCurrentUser(): OwnUser {
  const { user } = useSession();
  if (!user) {
    throw new Error('useCurrentUser needs a signed-in user (use it under RequireAuth)');
  }
  return user;
}
