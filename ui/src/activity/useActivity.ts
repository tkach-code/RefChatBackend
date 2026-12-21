import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { fetchNotifications } from '@/api/notifications';
import type { AppNotification } from '@/api/types';
import { NOTIFICATIONS_KEY, sortNotifications, unreadNotifications } from './notifications';

/**
 * Notifications this session marked read or deleted. The API changes Mongo in a queue job, so a list
 * read (or sent live) just after can still have them as they were: these are applied over it.
 */
const changedHere = new WeakMap<QueryClient, { read: Set<string>; deleted: Set<string> }>();

function changes(queryClient: QueryClient) {
  let entry = changedHere.get(queryClient);
  if (!entry) {
    entry = { read: new Set(), deleted: new Set() };
    changedHere.set(queryClient, entry);
  }
  return entry;
}

/** A list from the API, newest first, with this session's changes applied. */
export function withChanges(queryClient: QueryClient, list: AppNotification[]): AppNotification[] {
  const { read, deleted } = changes(queryClient);
  return sortNotifications(
    list.filter((item) => !deleted.has(item._id)).map((item) => (read.has(item._id) ? { ...item, read: true } : item))
  );
}

/** The current user's notifications, newest first (kept current by ActivityLive). */
export function useNotifications() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: async ({ signal }) => withChanges(queryClient, await fetchNotifications(signal))
  });
}

export function useUnreadActivity(): number {
  const { data } = useNotifications();
  return data ? unreadNotifications(data) : 0;
}

export function setRead(queryClient: QueryClient, notificationId: string, read = true): void {
  const record = changes(queryClient).read;
  if (read) {
    record.add(notificationId);
  } else {
    record.delete(notificationId);
  }
  queryClient.setQueryData<AppNotification[]>(NOTIFICATIONS_KEY, (list) =>
    list?.map((item) => (item._id === notificationId ? { ...item, read } : item))
  );
}

export function setDeleted(queryClient: QueryClient, notificationId: string): void {
  changes(queryClient).deleted.add(notificationId);
  queryClient.setQueryData<AppNotification[]>(NOTIFICATIONS_KEY, (list) => list?.filter((item) => item._id !== notificationId));
}
