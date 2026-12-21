import { useQueryClient } from '@tanstack/react-query';
import type { Post } from '@/api/types';
import { useSocketEvent } from '@/realtime/realtimeContext';
import { commentersKey, commentsKey, postKey, reactionsKey, refreshPost } from './postCache';

/**
 * Keeps shown posts current with the live events: a reaction or comment (relayed from the client that
 * made it, so its counts are not trusted) reloads the post and its lists; an edit or deletion changes
 * the post's own page and profiles (the feeds follow these events themselves, in useFeed).
 */
export function PostActivity() {
  const queryClient = useQueryClient();

  const onActivity = (data: { postId?: unknown }, list: 'comments' | 'reactions') => {
    const postId = `${data?.postId ?? ''}`;
    if (!postId) {
      return;
    }
    void refreshPost(queryClient, postId);
    if (list === 'comments') {
      void queryClient.invalidateQueries({ queryKey: commentsKey(postId) });
      void queryClient.invalidateQueries({ queryKey: commentersKey(postId) });
    } else {
      void queryClient.invalidateQueries({ queryKey: reactionsKey(postId) });
    }
  };

  useSocketEvent('update like', (data: { postId?: unknown }) => onActivity(data, 'reactions'));
  useSocketEvent('update comment', (data: { postId?: unknown }) => onActivity(data, 'comments'));
  // A new note shows on its author's profile.
  useSocketEvent('add post', (post: Post) => void queryClient.invalidateQueries({ queryKey: ['userPosts', `${post.userId}`] }));
  useSocketEvent('update post', (post: Post) => {
    queryClient.setQueryData<Post>(postKey(post._id), (current) => (current ? { ...current, ...post } : current));
    queryClient.setQueriesData<Post[]>({ queryKey: ['userPosts'] }, (posts) =>
      posts?.map((item) => (item._id === post._id ? { ...item, ...post } : item))
    );
  });
  useSocketEvent('delete post', (postId: string) => {
    queryClient.setQueriesData<Post[]>({ queryKey: ['userPosts'] }, (posts) => posts?.filter((item) => item._id !== `${postId}`));
    if (queryClient.getQueryData(postKey(`${postId}`))) {
      void queryClient.invalidateQueries({ queryKey: postKey(`${postId}`) });
    }
  });
  return null;
}
