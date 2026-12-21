import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { feedKey, type FeedData } from '@/feed/feedCache';
import { commentedBy } from '@/notes/commentedBy';
import { applyPost, changePost, isPostCached, postKey, shiftReaction } from '@/notes/postCache';
import { testPost } from '@/test/posts';

describe('post cache', () => {
  it('moves the user’s reaction between types, never below zero', () => {
    const counts = { like: 1, love: 0, happy: 0, wow: 0, sad: 0, angry: 0 };
    expect(shiftReaction(counts, null, 'love')).toMatchObject({ like: 1, love: 1 });
    expect(shiftReaction(counts, 'like', 'wow')).toMatchObject({ like: 0, wow: 1 });
    expect(shiftReaction(counts, 'sad', null)).toMatchObject({ sad: 0 });
  });

  it('changes a post on its page and in every feed that shows it', () => {
    const queryClient = new QueryClient();
    const post = testPost({ _id: 'a', commentsCount: 1 });
    queryClient.setQueryData(postKey('a'), post);
    queryClient.setQueryData<FeedData>(feedKey('all'), { pages: [{ posts: [post] }], pageParams: [1] });
    expect(isPostCached(queryClient, 'a')).toBe(true);
    expect(isPostCached(queryClient, 'b')).toBe(false);

    changePost(queryClient, 'a', (item) => ({ ...item, commentsCount: item.commentsCount + 1 }));
    expect(queryClient.getQueryData<typeof post>(postKey('a'))?.commentsCount).toBe(2);
    expect(queryClient.getQueryData<FeedData>(feedKey('all'))?.pages[0].posts[0].commentsCount).toBe(2);

    applyPost(queryClient, { ...post, post: 'edited' });
    expect(queryClient.getQueryData<FeedData>(feedKey('all'))?.pages[0].posts[0].post).toBe('edited');
    expect(queryClient.getQueryData(feedKey('images'))).toBeUndefined();
  });

  it('names who commented', () => {
    expect(commentedBy(['Ana'])).toBe('Commented by Ana');
    expect(commentedBy(['Ana', 'Bo'])).toBe('Commented by Ana and Bo');
    expect(commentedBy(['Ana', 'Bo', 'Cy'])).toBe('Commented by Ana, Bo and 1 other');
    expect(commentedBy(['Ana', 'Bo', 'Cy', 'Di'])).toBe('Commented by Ana, Bo and 2 others');
  });
});
