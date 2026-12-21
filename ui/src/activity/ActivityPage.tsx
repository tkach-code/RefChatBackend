import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { describeError } from '@/api/errors';
import { deleteNotification, markNotificationRead } from '@/api/notifications';
import type { AppNotification } from '@/api/types';
import { Avatar } from '@/components/Avatar';
import { Button, IconButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { mediaUrl } from '@/config';
import { fullDate, relativeTime } from '@/utils/time';
import { describeNotification, unreadNotifications } from './notifications';
import { setDeleted, setRead, useNotifications } from './useActivity';
import styles from './Activity.module.css';

/**
 * Activity: comments on, and reactions to, the user's notes, and new followers, newest first, with
 * unread ones marked in words. Opening one marks it read (design.md, Search, people and activity).
 */
export function ActivityPage() {
  const notifications = useNotifications();
  const unread = notifications.data ? unreadNotifications(notifications.data) : 0;
  let body;
  if (notifications.isPending) {
    body = <LoadingState label="Loading activity" />;
  } else if (notifications.isError) {
    body = <ErrorState error={notifications.error} onRetry={() => void notifications.refetch()} />;
  } else if (!notifications.data.length) {
    body = (
      <EmptyState
        title="Nothing here yet."
        message="When someone comments on or reacts to your notes, or starts following you, you’ll find it here."
      />
    );
  } else {
    body = (
      <ol className={styles.list} aria-label="Notifications">
        {notifications.data.map((item) => (
          <ActivityItem key={item._id} item={item} />
        ))}
      </ol>
    );
  }
  return (
    <>
      <PageHeader title="Activity" description={unread ? `${unread} unread` : undefined} />
      {body}
    </>
  );
}

function ActivityItem({ item }: { item: AppNotification }) {
  const queryClient = useQueryClient();
  const view = describeNotification(item);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thumbnail = item.imgId ? mediaUrl(item.imgId, item.imgVersion) : item.gifUrl || '';

  const markRead = () => {
    if (item.read) {
      return;
    }
    setRead(queryClient, item._id);
    markNotificationRead(item._id).catch(() => setRead(queryClient, item._id, false));
  };

  const remove = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteNotification(item._id);
      setDeleted(queryClient, item._id);
    } catch (failure) {
      const { title, message } = describeError(failure);
      setError(`${title}. ${message}`);
      setDeleting(false);
    }
  };

  return (
    <li className={[styles.item, item.read ? '' : styles.unread].join(' ')}>
      <Avatar
        username={item.userFrom?.username ?? '?'}
        avatarColor={item.userFrom?.avatarColor}
        profilePicture={item.userFrom?.profilePicture}
        size={40}
      />
      <div className={styles.body}>
        <Link className={styles.text} to={view.to} onClick={markRead}>
          {view.text}
        </Link>
        {view.excerpt && <p className={styles.excerpt}>{item.notificationType === 'comment' ? `“${view.excerpt}”` : view.excerpt}</p>}
        <p className={styles.meta}>
          {!item.read && <span className={styles.unreadLabel}>Unread</span>}
          <time dateTime={item.createdAt} title={fullDate(item.createdAt)}>
            {relativeTime(item.createdAt)}
          </time>
        </p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
      {thumbnail && <img className={styles.thumbnail} src={thumbnail} alt="" loading="lazy" />}
      <div className={styles.actions}>
        {!item.read && (
          <Button variant="tertiary" size="small" onClick={markRead}>
            Mark as read
          </Button>
        )}
        <IconButton icon="trash" label="Delete notification" disabled={deleting} onClick={() => void remove()} />
      </div>
    </li>
  );
}
