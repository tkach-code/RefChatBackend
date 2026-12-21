import type { QueryClient } from '@tanstack/react-query';
import { fetchPost, type FeedKind } from '@/api/posts';
import { isApiError } from '@/api/errors';
import type { Post, ReactionType, Reactions } from '@/api/types';
import { feedHas, feedKey, removePost, replacePost, type FeedData } from '@/feed/feedCache';

// A post can be cached in several places at once: its own page (['post', id]), any of the three
// feeds and its author's profile. These change it everywhere it is.

const FEEDS: FeedKind[] = ['all', 'images', 'videos'];

export const postKey = (postId: string) => ['post', postId] as const;
export const commentsKey = (postId: string) => ['comments', postId] as const;
export const commentersKey = (postId: string) => ['commenters', postId] as const;
export const reactionsKey = (postId: string) => ['reactions', postId] as const;
export const MY_REACTIONS_KEY = ['myReactions'] as const;

// A profile's notes: one list per user (people/peopleKeys.ts userPostsKey).
const USER_POSTS = { queryKey: ['userPosts'] };

function inUserPosts(queryClient: QueryClient, postId: string): Post | undefined {
  for (const [, posts] of queryClient.getQueriesData<Post[]>(USER_POSTS)) {
    const post = posts?.find((item) => item._id === postId);
    if (post) {
      return post;
    }
  }
  return undefined;
}

export function isPostCached(queryClient: QueryClient, postId: string): boolean {
  return (
    !!queryClient.getQueryData(postKey(postId)) ||
    FEEDS.some((kind) => feedHas(queryClient.getQueryData<FeedData>(feedKey(kind)), postId)) ||
    !!inUserPosts(queryClient, postId)
  );
}

/** Puts the post's new state wherever it is already shown. */
export function applyPost(queryClient: QueryClient, post: Post): void {
  if (queryClient.getQueryData(postKey(post._id))) {
    queryClient.setQueryData<Post>(postKey(post._id), (current) => (current ? { ...current, ...post } : current));
  }
  for (const kind of FEEDS) {
    queryClient.setQueryData<FeedData>(feedKey(kind), (data) => replacePost(data, post));
  }
  queryClient.setQueriesData<Post[]>(USER_POSTS, (posts) => posts?.map((item) => (item._id === post._id ? { ...item, ...post } : item)));
}

/** Changes a post's fields wherever it is shown (for optimistic updates). */
export function changePost(queryClient: QueryClient, postId: string, change: (post: Post) => Post): void {
  const current = queryClient.getQueryData<Post>(postKey(postId)) ?? findInFeeds(queryClient, postId);
  if (current) {
    applyPost(queryClient, change(current));
  }
}

export function dropPost(queryClient: QueryClient, postId: string): void {
  for (const kind of FEEDS) {
    queryClient.setQueryData<FeedData>(feedKey(kind), (data) => removePost(data, postId));
  }
  queryClient.setQueriesData<Post[]>(USER_POSTS, (posts) => posts?.filter((item) => item._id !== postId));
}

/** Reads the post again and shows its new state; a post now missing or hidden leaves the feeds. */
export async function refreshPost(queryClient: QueryClient, postId: string): Promise<void> {
  if (!isPostCached(queryClient, postId)) {
    return;
  }
  try {
    applyPost(queryClient, await fetchPost(postId));
  } catch (error) {
    if (isApiError(error) && error.status === 404) {
      dropPost(queryClient, postId);
      void queryClient.invalidateQueries({ queryKey: postKey(postId) });
    }
  }
}

/** The counts after the user's reaction changes from `from` to `to` (either may be none). */
export function shiftReaction(reactions: Reactions, from: ReactionType | null, to: ReactionType | null): Reactions {
  const next = { ...reactions };
  if (from) {
    next[from] = Math.max(0, (Number(next[from]) || 0) - 1);
  }
  if (to) {
    next[to] = (Number(next[to]) || 0) + 1;
  }
  return next;
}

function findInFeeds(queryClient: QueryClient, postId: string): Post | undefined {
  for (const kind of FEEDS) {
    const data = queryClient.getQueryData<FeedData>(feedKey(kind));
    const post = data?.pages.flatMap((page) => page.posts).find((item) => item._id === postId);
    if (post) {
      return post;
    }
  }
  return inUserPosts(queryClient, postId);
}
