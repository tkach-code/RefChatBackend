import { describe, expect, it } from 'vitest';
import type { Post } from '@/api/types';
import { inFeed } from '@/api/posts';
import { feedHas, prependPosts, removePost, replacePost, type FeedData } from '@/feed/feedCache';
import { testPost } from '@/test/posts';

const data = (...pages: Post[][]): FeedData => ({ pages: pages.map((posts) => ({ posts })), pageParams: pages.map((_, i) => i + 1) });

describe('feed cache', () => {
  const a = testPost({ _id: 'a' });
  const b = testPost({ _id: 'b' });
  const c = testPost({ _id: 'c' });

  it('puts new posts on top of the first page, once', () => {
    const result = prependPosts(data([a], [b]), [c, a]);
    expect(result?.pages.map((page) => page.posts.map((post) => post._id))).toEqual([['c', 'a'], ['b']]);
  });

  it('replaces a post in place and removes one from any page', () => {
    const replaced = replacePost(data([a], [b]), { ...b, post: 'edited' });
    expect(replaced?.pages[1].posts[0].post).toBe('edited');
    const removed = removePost(data([a], [b]), 'b');
    expect(feedHas(removed, 'b')).toBe(false);
    expect(feedHas(removed, 'a')).toBe(true);
  });

  it('leaves the data as it is when the post is not there', () => {
    const original = data([a]);
    expect(replacePost(original, c)).toBe(original);
    expect(removePost(original, 'c')).toBe(original);
    expect(prependPosts(undefined, [a])).toBeUndefined();
  });

  it('sorts posts into feeds as the API does', () => {
    expect(inFeed('images', testPost({ imgId: 'posts/x.png', imgVersion: '1' }))).toBe(true);
    expect(inFeed('images', testPost({ gifUrl: 'https://media.example/x.gif' }))).toBe(true);
    expect(inFeed('images', testPost({}))).toBe(false);
    expect(inFeed('videos', testPost({ videoId: 'posts/x.mp4' }))).toBe(true);
    expect(inFeed('all', testPost({}))).toBe(true);
  });
});
