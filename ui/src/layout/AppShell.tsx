import { Outlet, ScrollRestoration } from 'react-router';
import { ActivityLive } from '@/activity/ActivityLive';
import { ChatActivity } from '@/chat/ChatActivity';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PostActivity } from '@/notes/PostActivity';
import { PeopleActivity } from '@/people/PeopleActivity';
import { Rail } from '@/people/Rail';
import { BottomNav } from './BottomNav';
import { Header } from './Header';
import { NotebookIndex } from './NotebookIndex';
import styles from './AppShell.module.css';

/** The signed-in layout: header, notebook index, reading column, contextual rail, bottom navigation. */
export function AppShell() {
  const wide = useMediaQuery('(min-width: 1100px)');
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
        {/* The rail shows on wide screens only (AppShell.module.css); it isn't built, nor its lists read, on others. */}
        <div className={styles.rail}>{wide && <Rail />}</div>
      </div>
      <BottomNav />
      <PostActivity />
      <PeopleActivity />
      <ChatActivity />
      <ActivityLive />
      {/* Back from a note keeps the feed where it was. */}
      <ScrollRestoration />
    </div>
  );
}
