import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import styles from './AuthLayout.module.css';

/** Shown when a screen fails to render: a plain message and a way back, never a blank page. */
export function RouteError() {
  const error = useRouteError();
  useDocumentTitle('Something went wrong');
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <main className={styles.page}>
        <h1>Page not found</h1>
        <Link to="/">Go to Home</Link>
      </main>
    );
  }
  return (
    <main className={styles.page}>
      <h1>RefChat</h1>
      <ErrorState error={error} onRetry={() => window.location.reload()} />
      <Link to="/">Go to Home</Link>
    </main>
  );
}
