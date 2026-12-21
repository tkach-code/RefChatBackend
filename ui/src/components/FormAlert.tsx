import styles from './FormAlert.module.css';

/** The form's error (from the API) or confirmation, announced when it appears. */
export function FormAlert({ message, tone = 'error' }: { message?: string; tone?: 'error' | 'success' }) {
  if (!message) {
    return null;
  }
  return (
    <p className={tone === 'error' ? styles.alert : styles.notice} role={tone === 'error' ? 'alert' : 'status'}>
      {message}
    </p>
  );
}
