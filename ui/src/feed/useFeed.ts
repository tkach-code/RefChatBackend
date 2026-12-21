import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { fetchFeedPage, inFeed, type FeedKind } from '@/api/posts';
import type { Post } from '@/api/types';
import { useSocketEvent } from '@/realtime/realtimeContext';
import { useCurrentUser } from '@/session/sessionContext';
import { feedHas, feedKey, prependPosts, removePost, replacePost, type FeedData } from './feedCache';

/**
 * A feed, 10 posts a page with Load more, kept up to date by the post socket events. Posts from others
 * wait in `waiting` until the user chooses to show them, so the list never moves while they read; the
 * user's own posts go straight to the top.
 */
export function useFeed(kind: FeedKind) {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const key = feedKey(kind);
  const query = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => fetchFeedPage(kind, pageParam, signal),
    initialPageParam: 1,
    // Only an empty page ends the feed: a page can come back short while posts are deleted.
    getNextPageParam: (lastPage, pages) => (lastPage.posts.length === 0 ? undefined : pages.length + 1)
  });
  const [waiting, setWaiting] = useState<Post[]>([]);
  const ownQueue = useRef<Post[]>([]);
  const fetching = query.isFetching;
  useEffect(() => {
    if (!fetching && ownQueue.current.length > 0) {
      const own = ownQueue.current;
      ownQueue.current = [];
      queryClient.setQueryData<FeedData>(key, (data) => prependPosts(data, own));
    }
  }, [fetching, queryClient, key]);

  const update = useCallback(
    (change: (data: FeedData | undefined) => FeedData | undefined) => queryClient.setQueryData<FeedData>(key, change),
    [queryClient, key]
  );

  useSocketEvent('add post', (post: Post) => {
    if (!inFeed(kind, post) || feedHas(queryClient.getQueryData<FeedData>(key), post._id)) {
      return;
    }
    if (`${post.userId}` === me._id) {
      // While a page is loading, its answer may predate this post and would drop it: hold it until then.
      if (queryClient.isFetching({ queryKey: key }) > 0) {
        ownQueue.current = [post, ...ownQueue.current];
      } else {
        update((data) => prependPosts(data, [post]));
      }
    } else {
      setWaiting((current) => (current.some((item) => item._id === post._id) ? current : [post, ...current]));
    }
  });

  useSocketEvent('update post', (post: Post) => {
    // An edit can take a post out of the images or videos feed (its media removed).
    if (!inFeed(kind, post)) {
      update((data) => removePost(data, post._id));
    } else {
      update((data) => replacePost(data, post));
    }
    setWaiting((current) => current.map((item) => (item._id === post._id ? { ...item, ...post } : item)));
  });

  useSocketEvent('delete post', (postId: string) => {
    update((data) => removePost(data, `${postId}`));
    setWaiting((current) => current.filter((item) => item._id !== `${postId}`));
  });

  const showWaiting = useCallback(() => {
    update((data) => prependPosts(data, waiting));
    setWaiting([]);
  }, [update, waiting]);

  const posts = query.data?.pages.flatMap((page) => page.posts) ?? [];
  return { query, posts, waiting, showWaiting };
}
