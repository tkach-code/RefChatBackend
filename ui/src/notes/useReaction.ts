import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchMyReactions, react, unreact } from '@/api/discussion';
import { describeError } from '@/api/errors';
import type { Post, ReactionType } from '@/api/types';
import { useRealtime } from '@/realtime/realtimeContext';
import { useCurrentUser } from '@/session/sessionContext';
import { changePost, MY_REACTIONS_KEY, reactionsKey, shiftReaction } from './postCache';

/**
 * The user's reaction to a post and how to change it. Changes show at once and roll back, with a
 * message, if the API refuses; one change at a time. The user's reactions are read once (they come from
 * the database, a second or two behind) and then kept by these changes.
 */
export function useReaction(post: Post) {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const { socket } = useRealtime();
  const mine = useQuery({
    queryKey: MY_REACTIONS_KEY,
    queryFn: ({ signal }) => fetchMyReactions(me.username, signal),
    staleTime: Infinity
  });
  const current: ReactionType | null = mine.data?.[post._id] ?? null;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setMine = (type: ReactionType | null) =>
    queryClient.setQueryData<Record<string, ReactionType>>(MY_REACTIONS_KEY, (map) => {
      const next = { ...(map ?? {}) };
      if (type) {
        next[post._id] = type;
      } else {
        delete next[post._id];
      }
      return next;
    });

  /** Reacts with `type`; the same type again removes the reaction. */
  const choose = async (type: ReactionType) => {
    if (pending) {
      return;
    }
    const before = current;
    const after = before === type ? null : type;
    setPending(true);
    setError(null);
    setMine(after);
    changePost(queryClient, post._id, (item) => ({ ...item, reactions: shiftReaction(item.reactions, before, after) }));
    try {
      if (after) {
        await react(post._id, after, me.profilePicture);
      } else {
        await unreact(post._id, before!);
      }
      // Tell the others who see the post; the server passes it on as `update like`.
      socket?.emit('reaction', {
        postId: post._id,
        type: after ?? '',
        username: me.username,
        avataColor: me.avatarColor,
        profilePicture: me.profilePicture
      });
      void queryClient.invalidateQueries({ queryKey: reactionsKey(post._id) });
    } catch (failure) {
      setMine(before);
      changePost(queryClient, post._id, (item) => ({ ...item, reactions: shiftReaction(item.reactions, after, before) }));
      setError(`Your reaction wasn’t saved. ${describeError(failure).message}`);
    } finally {
      setPending(false);
    }
  };

  /** Sets the user's reaction as read for this one post (current, from the cache). */
  const setKnown = (type: ReactionType | null) => {
    if (!pending && type !== current) {
      setMine(type);
    }
  };

  return { current, choose, pending, error, setKnown };
}
