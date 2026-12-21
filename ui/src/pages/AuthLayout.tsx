import { Link, Outlet } from 'react-router';
import styles from './AuthLayout.module.css';

/** The signed-out pages (sign in, sign up, password recovery): one narrow sheet, no navigation. */
export function AuthLayout() {
  return (
    <main id="content" className={styles.page}>
      <Link to="/login" className={styles.wordmark}>
        RefChat
      </Link>
      <Outlet />
    </main>
  );
}
