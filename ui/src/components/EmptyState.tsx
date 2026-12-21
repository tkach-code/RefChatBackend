import type { ReactNode } from 'react';
import styles from './States.module.css';

/** What a screen shows when it has nothing yet, and what the user can do about it. */
export function EmptyState({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  return (
    <section className={styles.state}>
      <h2 className={styles.title}>{title}</h2>
      {message && <p className={styles.message}>{message}</p>}
      {action}
    </section>
  );
}
