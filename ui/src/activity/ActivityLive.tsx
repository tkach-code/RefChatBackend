import { useQueryClient } from '@tanstack/react-query';
import type { AppNotification } from '@/api/types';
import { useSocketEvent } from '@/realtime/realtimeContext';
import { useCurrentUser } from '@/session/sessionContext';
import { NOTIFICATIONS_KEY } from './notifications';
import { setDeleted, setRead, withChanges } from './useActivity';

/**
 * Keeps notifications current (doc/06-realtime-sockets.md): `insert notification` brings the whole
 * list, which replaces the one held; marking read and deleting come back to every tab of the user.
 */
export function ActivityLive() {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  useSocketEvent('insert notification', (list: AppNotification[], target?: { userTo?: string }) => {
    if (Array.isArray(list) && (!target?.userTo || `${target.userTo}` === me._id)) {
      queryClient.setQueryData(NOTIFICATIONS_KEY, withChanges(queryClient, list));
    }
  });
  useSocketEvent('update notification', (id: string) => setRead(queryClient, `${id}`));
  useSocketEvent('delete notification', (id: string) => setDeleted(queryClient, `${id}`));
  return null;
}
