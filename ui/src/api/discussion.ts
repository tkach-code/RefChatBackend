import { api } from './client';
import type { Comment, Reaction, ReactionType } from './types';

const id = encodeURIComponent;

/** A post's comments, oldest first (the API sends newest first). */
export async function fetchComments(postId: string, signal?: AbortSignal): Promise<Comment[]> {
  const response = await api.get<{ comments: Comment[] }>(`/post/comments/${id(postId)}`, signal);
  return [...(response.comments ?? [])].reverse();
}

/** Who commented: each name once (the cache can repeat them), with the number of comments. */
export async function fetchCommenters(postId: string, signal?: AbortSignal): Promise<{ count: number; names: string[] }> {
  const response = await api.get<{ comments: { count?: number; names?: string[] } | [] }>(`/post/commentsnames/${id(postId)}`, signal);
  const list = Array.isArray(response.comments) ? {} : response.comments;
  return { count: list.count ?? 0, names: [...new Set(list.names ?? [])] };
}

export function addComment(postId: string, comment: string, profilePicture: string): Promise<void> {
  return api.post('/post/comment', { postId, comment, profilePicture });
}

/** Everyone's reactions to a post, newest first. */
export async function fetchReactions(postId: string, signal?: AbortSignal): Promise<Reaction[]> {
  const response = await api.get<{ reactions: Reaction[] }>(`/post/reactions/${id(postId)}`, signal);
  return (response.reactions ?? []).filter((reaction) => reaction.type);
}

/** The user's reaction to one post (from the cache, so current), or null. */
export async function fetchMyReaction(postId: string, username: string, signal?: AbortSignal): Promise<ReactionType | null> {
  const response = await api.get<{ reactions: Partial<Reaction> }>(`/post/single/reaction/username/${id(username)}/${id(postId)}`, signal);
  return (response.reactions?.type as ReactionType) || null;
}

/** The user's reactions, by post (read from the database, so a second or two behind). */
export async function fetchMyReactions(username: string, signal?: AbortSignal): Promise<Record<string, ReactionType>> {
  const response = await api.get<{ reactions: Reaction[] }>(`/post/reactions/username/${id(username)}`, signal);
  return Object.fromEntries(
    (response.reactions ?? []).filter((reaction) => reaction.type).map((reaction) => [`${reaction.postId}`, reaction.type as ReactionType])
  );
}

/** Adds the user's reaction, or replaces the one they had: the server works out the counts. */
export function react(postId: string, type: ReactionType, profilePicture: string): Promise<void> {
  return api.post('/post/reaction', { postId, type, profilePicture });
}

/** Removes the user's reaction. The last two path segments are ignored by the API but must be there. */
export function unreact(postId: string, type: ReactionType): Promise<void> {
  return api.delete(`/post/reaction/${id(postId)}/${type}/${id('{}')}`);
}
