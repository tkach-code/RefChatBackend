import { api, upload } from './client';
import type { Post, PostPrivacy } from './types';

/** The three feeds: all posts, posts with an image or GIF, posts with a video. */
export type FeedKind = 'all' | 'images' | 'videos';

export interface FeedPage {
  posts: Post[];
  /** Only the `all` feed counts its posts. */
  totalPosts?: number;
}

/**
 * One page (from 1, 10 posts; fewer while posts are deleted) of the posts the current user may see. The API continues each page where this
 * user's previous page ended, so new posts don't shift a page; page 1 starts over.
 */
export function fetchFeedPage(kind: FeedKind, page: number, signal?: AbortSignal): Promise<FeedPage> {
  return api.get<FeedPage>(`/post/${kind}/${page}`, signal);
}

export async function fetchPost(postId: string, signal?: AbortSignal): Promise<Post> {
  const response = await api.get<{ post: Post }>(`/post/${encodeURIComponent(postId)}`, signal);
  return response.post;
}

/** Whether a post belongs in a feed: the same rule as the API's feeds. */
export function inFeed(kind: FeedKind, post: Pick<Post, 'imgId' | 'imgVersion' | 'gifUrl' | 'videoId'>): boolean {
  if (kind === 'images') {
    return !!((post.imgId && post.imgVersion) || post.gifUrl);
  }
  if (kind === 'videos') {
    return !!post.videoId;
  }
  return true;
}

/** What the composer sends: the post's own fields, and at most one new file. */
export interface NoteInput {
  post: string;
  feelings: string;
  bgColor: string;
  privacy: PostPrivacy;
  /** A new image or video as a data URL; null keeps the post's current media (on edit) or none. */
  file: { kind: 'image' | 'video'; dataUrl: string } | null;
  /** On edit, with no new file: whether to keep the current image or video (false removes it). */
  keepMedia?: boolean;
}

const fields = (input: NoteInput, profilePicture: string) => ({
  post: input.post,
  feelings: input.feelings,
  bgColor: input.bgColor,
  privacy: input.privacy,
  profilePicture
});

/** Publishes a note; a file goes to the upload endpoints (50 MB through the gateway) with progress. */
export async function createNote(input: NoteInput, profilePicture: string, onProgress?: (sent: number) => void): Promise<void> {
  const body = { ...fields(input, profilePicture), gifUrl: '' };
  if (input.file?.kind === 'image') {
    await upload('POST', '/post/image/post', { ...body, image: input.file.dataUrl }, onProgress);
  } else if (input.file?.kind === 'video') {
    await upload('POST', '/post/video/post', { ...body, video: input.file.dataUrl }, onProgress);
  } else {
    await api.post('/post', body);
  }
}

/**
 * Saves an edit. The API's endpoints decide what happens to the media: the plain update keeps the image
 * whose ids it is sent and drops any video; the video endpoint keeps a video whose ids it is sent (it
 * still wants a non-empty `video`); a new file is uploaded. The GIF is always kept.
 */
export async function updateNote(post: Post, input: NoteInput, profilePicture: string, onProgress?: (sent: number) => void): Promise<void> {
  const path = encodeURIComponent(post._id);
  const body = { ...fields(input, profilePicture), gifUrl: post.gifUrl };
  if (input.file?.kind === 'image') {
    await upload('PUT', `/post/image/${path}`, { ...body, image: input.file.dataUrl }, onProgress);
  } else if (input.file?.kind === 'video') {
    await upload('PUT', `/post/video/${path}`, { ...body, video: input.file.dataUrl }, onProgress);
  } else if (input.keepMedia && post.videoId) {
    await api.put(`/post/video/${path}`, { ...body, video: post.videoId, videoId: post.videoId, videoVersion: post.videoVersion });
  } else {
    const keepImage = input.keepMedia && post.imgId;
    await api.put(`/post/${path}`, { ...body, imgId: keepImage ? post.imgId : '', imgVersion: keepImage ? post.imgVersion : '' });
  }
}

export function deleteNote(postId: string): Promise<void> {
  return api.delete(`/post/${encodeURIComponent(postId)}`);
}
