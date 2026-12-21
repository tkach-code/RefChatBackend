import type { InfiniteData } from '@tanstack/react-query';
import type { FeedKind, FeedPage } from '@/api/posts';
import type { Post } from '@/api/types';

// Changes to a cached feed from live events and the user's own actions, without refetching.

export type FeedData = InfiniteData<FeedPage, number>;

export const feedKey = (kind: FeedKind) => ['feed', kind] as const;

export function feedHas(data: FeedData | undefined, postId: string): boolean {
  return !!data?.pages.some((page) => page.posts.some((post) => post._id === postId));
}

/** Puts posts at the top of the first page (newest first), leaving out any already there. */
export function prependPosts(data: FeedData | undefined, posts: Post[]): FeedData | undefined {
  if (!data || posts.length === 0) {
    return data;
  }
  const fresh = posts.filter((post) => !feedHas(data, post._id));
  if (fresh.length === 0) {
    return data;
  }
  const [first, ...rest] = data.pages;
  return { ...data, pages: [{ ...first, posts: [...fresh, ...first.posts] }, ...rest] };
}

/** Replaces a post where it is, keeping its place in the feed. */
export function replacePost(data: FeedData | undefined, updated: Post): FeedData | undefined {
  if (!data || !feedHas(data, updated._id)) {
    return data;
  }
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      posts: page.posts.map((post) => (post._id === updated._id ? { ...post, ...updated } : post))
    }))
  };
}

export function removePost(data: FeedData | undefined, postId: string): FeedData | undefined {
  if (!data || !feedHas(data, postId)) {
    return data;
  }
  return { ...data, pages: data.pages.map((page) => ({ ...page, posts: page.posts.filter((post) => post._id !== postId) })) };
}
