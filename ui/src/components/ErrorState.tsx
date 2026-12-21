import { describeError } from '@/api/errors';
import { Button } from './Button';
import styles from './States.module.css';

/** A failed load, said plainly by kind (offline, not found, ...), with Try again when that can help. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { title, message, retryable } = describeError(error);
  return (
    <section className={styles.state} role="alert">
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.message}>{message}</p>
      {onRetry && retryable && (
        <Button variant="secondary" icon="retry" onClick={onRetry}>
          Try again
        </Button>
      )}
    </section>
  );
}
