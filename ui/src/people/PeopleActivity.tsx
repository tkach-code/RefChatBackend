import { useQueryClient } from '@tanstack/react-query';
import { SESSION_KEY } from '@/session/queryClient';
import { useSocketEvent } from '@/realtime/realtimeContext';
import type { UserImage } from '@/api/types';
import { followersKey, USER_IMAGES_KEY, userKey } from './peopleKeys';

/**
 * Keeps people current with the live events, which go to every online user: only the person they are
 * about is reloaded, and only where it is on screen (invalidating an unused query fetches nothing). A
 * block or unblock made in another tab reloads the session's list.
 */
export function PeopleActivity() {
  const queryClient = useQueryClient();
  const reloadPerson = (userId: unknown) => {
    const id = typeof userId === 'string' ? userId : (userId as { _id?: unknown } | null)?._id;
    if (!id) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: userKey(`${id}`) });
    void queryClient.invalidateQueries({ queryKey: followersKey(`${id}`) });
  };
  // The followee's data; `{ userId }` of the unfollowed user; the changed user (or `{ userId: user }`).
  useSocketEvent('add follower', (followee: { _id?: unknown }) => reloadPerson(followee?._id));
  useSocketEvent('remove follower', (data: { userId?: unknown }) => reloadPerson(data?.userId));
  useSocketEvent('update user', (data: { _id?: unknown; userId?: unknown }) => reloadPerson(data?._id ?? data?.userId));
  // An image id: taken off the Photos tabs that list it (its owner removed it).
  useSocketEvent('delete image', (imageId: unknown) => {
    if (imageId) {
      queryClient.setQueriesData<UserImage[]>({ queryKey: USER_IMAGES_KEY }, (images) =>
        images?.filter((image) => image._id !== `${imageId}`)
      );
    }
  });
  useSocketEvent('blocked user id', () => void queryClient.invalidateQueries({ queryKey: SESSION_KEY }));
  useSocketEvent('unblocked user id', () => void queryClient.invalidateQueries({ queryKey: SESSION_KEY }));
  return null;
}
