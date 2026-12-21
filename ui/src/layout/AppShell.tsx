import { Outlet, ScrollRestoration } from 'react-router';
import { PostActivity } from '@/notes/PostActivity';
import { BottomNav } from './BottomNav';
import { Header } from './Header';
import { NotebookIndex } from './NotebookIndex';
import styles from './AppShell.module.css';

/** The signed-in layout: header, notebook index, reading column, contextual rail, bottom navigation. */
export function AppShell() {
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#content">
        Skip to content
      </a>
      <Header />
      <div className={styles.layout}>
        <div className={styles.index}>
          <NotebookIndex />
        </div>
        <main id="content" className={styles.main} tabIndex={-1}>
          <Outlet />
        </main>
        {/* The contextual rail (people to follow, online now) is filled in with People (ui/PLAN.md S9). */}
        <div className={styles.rail} />
      </div>
      <BottomNav />
      <PostActivity />
      {/* Back from a note keeps the feed where it was. */}
      <ScrollRestoration />
    </div>
  );
}
