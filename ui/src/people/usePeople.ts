import { useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { describeError } from '@/api/errors';
import { block, fetchFollowing, fetchUser, findUserId, follow, unblock, unfollow } from '@/api/people';
import type { PersonSummary, PublicUser } from '@/api/types';
import { useRealtime } from '@/realtime/realtimeContext';
import { SESSION_KEY } from '@/session/queryClient';
import { useCurrentUser, useSession } from '@/session/sessionContext';
import { FOLLOWING_KEY, followersKey, ONLINE_KEY, PEOPLE_KEY, SUGGESTIONS_KEY, userIdKey, userKey } from './peopleKeys';

/** Remembers a listed user's id by name, so opening their profile needn't search for it. */
export function rememberPerson(queryClient: QueryClient, person: Pick<PersonSummary, '_id' | 'username'>): void {
  queryClient.setQueryData(userIdKey(person.username), `${person._id}`);
}

/** A profile by username: the id (searched for when not known), then the user. */
export function usePerson(username: string) {
  const idQuery = useQuery({
    queryKey: userIdKey(username),
    queryFn: ({ signal }) => findUserId(username, signal),
    staleTime: Infinity
  });
  const userId = idQuery.data ?? null;
  const userQuery = useQuery({
    queryKey: userKey(userId ?? ''),
    queryFn: ({ signal }) => fetchUser(userId!, signal),
    enabled: !!userId
  });
  const notFound = idQuery.isSuccess && !userId;
  return {
    user: userQuery.data,
    userId,
    isPending: idQuery.isPending || (!!userId && userQuery.isPending),
    notFound: notFound || (userQuery.isError && isNotFound(userQuery.error)),
    error: idQuery.error ?? (userQuery.isError && !isNotFound(userQuery.error) ? userQuery.error : null),
    retry: () => void (idQuery.isError ? idQuery.refetch() : userQuery.refetch())
  };
}

const isNotFound = (error: unknown) => (error as { status?: number })?.status === 404;

/** The ids of users online now (from the live connection). */
export function useOnline(): Set<string> {
  const { data } = useQuery<string[]>({ queryKey: ONLINE_KEY, queryFn: () => [], enabled: false, staleTime: Infinity });
  return new Set(data ?? []);
}

/** The people the current user follows. */
export function useFollowing() {
  return useQuery({ queryKey: FOLLOWING_KEY, queryFn: ({ signal }) => fetchFollowing(signal) });
}

/** Follow or unfollow a user: shown at once, rolled back with a message if refused; one change at a time. */
export function useFollow(person: PersonSummary) {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const { socket } = useRealtime();
  const following = useFollowing();
  const isFollowing = !!following.data?.some((user) => `${user._id}` === `${person._id}`);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const adjust = (followed: boolean) => {
    const step = followed ? 1 : -1;
    queryClient.setQueryData<PublicUser>(userKey(`${person._id}`), (user) =>
      user ? { ...user, followersCount: Math.max(0, (user.followersCount || 0) + step) } : user
    );
    queryClient.setQueryData(FOLLOWING_KEY, (list: typeof following.data) => {
      const rest = (list ?? []).filter((user) => `${user._id}` !== `${person._id}`);
      return followed ? [...rest, { followersCount: 0, followingCount: 0, postCount: 0, ...person, _id: `${person._id}` }] : rest;
    });
  };

  const toggle = async () => {
    if (pending || following.isPending) {
      return;
    }
    const wasFollowing = isFollowing;
    setPending(true);
    setError(null);
    adjust(!wasFollowing);
    try {
      if (wasFollowing) {
        await unfollow(`${person._id}`, me._id);
        // The others' counts change through `remove follower`, which the server relays from this.
        socket?.emit('unfollow user', { userId: `${person._id}` });
      } else {
        await follow(`${person._id}`);
      }
      void queryClient.invalidateQueries({ queryKey: followersKey(`${person._id}`) });
      void queryClient.invalidateQueries({ queryKey: SUGGESTIONS_KEY });
      // The feed may now include (or leave out) their Followers notes.
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
    } catch (failure) {
      adjust(wasFollowing);
      setError(`${wasFollowing ? 'You still follow' : 'You don’t follow'} ${person.username}. ${describeError(failure).message}`);
    } finally {
      setPending(false);
    }
  };

  return { isFollowing, toggle, pending: pending || following.isPending, error };
}

/** Block or unblock a user. A block hides both users from each other, so what shows them is reloaded. */
export function useBlock(person: Pick<PersonSummary, '_id' | 'username'>) {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const { setUser } = useSession();
  const { socket } = useRealtime();
  const isBlocked = (me.blocked ?? []).map(String).includes(`${person._id}`);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (toBlocked: boolean): Promise<boolean> => {
    setPending(true);
    setError(null);
    try {
      const userId = `${person._id}`;
      await (toBlocked ? block(userId) : unblock(userId));
      const blocked = (me.blocked ?? []).map(String).filter((item) => item !== userId);
      setUser({ ...me, blocked: toBlocked ? [...blocked, userId] : blocked });
      // The blocker's other tabs hear of it (the blocked user is not told).
      socket?.emit(toBlocked ? 'block user' : 'unblock user', { blockedUser: userId, blockedBy: me._id });
      for (const key of [
        ['feed'],
        ['post'],
        ['userPosts'],
        ['user'],
        ['followers'],
        FOLLOWING_KEY,
        PEOPLE_KEY,
        SUGGESTIONS_KEY,
        ['search'],
        // Settings' list of blocked people (settings/settingsKeys.ts).
        ['blocked']
      ]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      queryClient.removeQueries({ queryKey: userKey(userId) });
      return true;
    } catch (failure) {
      setError(describeError(failure).message);
      return false;
    } finally {
      setPending(false);
    }
  };

  return {
    isBlocked,
    block: () => change(true),
    unblock: () => change(false),
    pending,
    error,
    reloadSession: () => queryClient.invalidateQueries({ queryKey: SESSION_KEY })
  };
}
