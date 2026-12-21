import { useRealtime } from '@/realtime/realtimeContext';
import styles from './ConnectionStatus.module.css';

/** A small, polite note while live updates are lost and being restored: not an error page. */
export function ConnectionStatus() {
  const { status } = useRealtime();
  return (
    <div role="status" aria-live="polite">
      {status === 'reconnecting' && <p className={styles.status}>Reconnecting… live updates will resume shortly.</p>}
    </div>
  );
}
