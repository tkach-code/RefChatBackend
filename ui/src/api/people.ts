import { api } from './client';
import type { FollowUser, Post, PublicUser, SearchUser, UserImage } from './types';

const id = encodeURIComponent;

export const PEOPLE_PAGE_SIZE = 12;

/** People who match a username (case-insensitive, anywhere in the name); users across a block are left out. */
export async function searchPeople(query: string, signal?: AbortSignal): Promise<SearchUser[]> {
  const response = await api.get<{ search: SearchUser[] }>(`/user/profile/search/${id(query)}`, signal);
  return response.search ?? [];
}

/**
 * The id of the user with this exact username (usernames are unique, compared without case), or null.
 * The API has no lookup by name, so this searches and keeps the exact match.
 */
export async function findUserId(username: string, signal?: AbortSignal): Promise<string | null> {
  const wanted = username.toLowerCase();
  const found = (await searchPeople(username, signal)).find((user) => user.username.toLowerCase() === wanted);
  return found ? `${found._id}` : null;
}

/** A user's profile; 404 when missing or across a block. */
export async function fetchUser(userId: string, signal?: AbortSignal): Promise<PublicUser> {
  const response = await api.get<{ user: PublicUser }>(`/user/profile/${id(userId)}`, signal);
  return response.user;
}

/** A user's notes that the current user may see, newest first. */
export async function fetchUserPosts(user: Pick<PublicUser, '_id' | 'username' | 'uId'>, signal?: AbortSignal): Promise<Post[]> {
  const response = await api.get<{ posts: Post[] }>(
    `/user/profile/posts/${id(user.username)}/${id(user._id)}/${id(user.uId ?? '0')}`,
    signal
  );
  return response.posts ?? [];
}

/** A page (from 1, 12 people) of everyone the current user may see, besides themself. */
export async function fetchPeoplePage(page: number, signal?: AbortSignal): Promise<{ users: PublicUser[]; totalUsers: number }> {
  const response = await api.get<{ users: PublicUser[]; totalUsers: number }>(`/user/all/${page}`, signal);
  return { users: response.users ?? [], totalUsers: response.totalUsers ?? 0 };
}

/** Up to 10 people the current user doesn't follow yet. */
export async function fetchSuggestions(signal?: AbortSignal): Promise<PublicUser[]> {
  const response = await api.get<{ users: PublicUser[] }>('/user/profile/user/suggestions', signal);
  return response.users ?? [];
}

export async function fetchFollowers(userId: string, signal?: AbortSignal): Promise<FollowUser[]> {
  const response = await api.get<{ followers: FollowUser[] }>(`/user/followers/${id(userId)}`, signal);
  return response.followers ?? [];
}

/** The people the current user follows (the API has this list only for the current user). */
export async function fetchFollowing(signal?: AbortSignal): Promise<FollowUser[]> {
  const response = await api.get<{ following: FollowUser[] }>('/user/following', signal);
  return response.following ?? [];
}

export function follow(userId: string): Promise<void> {
  return api.put(`/user/follow/${id(userId)}`);
}

export function unfollow(userId: string, myId: string): Promise<void> {
  return api.put(`/user/unfollow/${id(userId)}/${id(myId)}`);
}

export function block(userId: string): Promise<void> {
  return api.put(`/user/block/${id(userId)}`);
}

export function unblock(userId: string): Promise<void> {
  return api.put(`/user/unblock/${id(userId)}`);
}

/** A user's uploaded images that the current user may see. */
export async function fetchUserImages(userId: string, signal?: AbortSignal): Promise<UserImage[]> {
  const response = await api.get<{ images: UserImage[] }>(`/images/${id(userId)}`, signal);
  return response.images ?? [];
}

/**
 * Takes one of the current user's images off their Photos. A note or avatar that uses the same file keeps
 * it: the API deletes the file only when nothing uses it any more.
 */
export function deleteUserImage(imageId: string): Promise<void> {
  return api.delete(`/images/${id(imageId)}`);
}
