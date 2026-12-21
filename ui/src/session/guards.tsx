import type { ReactNode } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { safeNext } from './next';
import { useSession } from './sessionContext';

/** Renders its children for a signed-in user; otherwise sends them to sign in, and back here after. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  if (session.status === 'loading') {
    return <LoadingState label="Opening your notebook" />;
  }
  if (session.status === 'error') {
    return <ErrorState error={session.error} onRetry={session.retry} />;
  }
  if (session.status === 'signedOut') {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return children;
}

/** Renders its children (sign in, sign up, ...) only when signed out; a signed-in user goes on. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const session = useSession();
  const [params] = useSearchParams();
  if (session.status === 'loading') {
    return <LoadingState label="Loading" />;
  }
  if (session.status === 'signedIn') {
    return <Navigate to={safeNext(params.get('next'))} replace />;
  }
  return children;
}
