import { useUnreadActivity } from '@/activity/useActivity';
import { useUnreadChats } from '@/chat/useChat';
import type { NavItem } from './navigation';
import styles from './UnreadBadge.module.css';

/** The count after a navigation label: shown as a number, read as "(2 unread)". */
export function UnreadBadge({ kind }: { kind: NavItem['unread'] }) {
  const chats = useUnreadChats();
  const activity = useUnreadActivity();
  const count = kind === 'chat' ? chats : kind === 'activity' ? activity : 0;
  if (!count) {
    return null;
  }
  return (
    <>
      <span className={styles.badge} aria-hidden="true">
        {count}
      </span>
      {/* The space outside the span: names are built from trimmed parts. */} <span className="visually-hidden">({count} unread)</span>
    </>
  );
}
