import { api, upload } from './client';
import type { NotificationSettings, PublicUser, SocialLinks } from './types';

export interface BasicInfo {
  quote: string;
  work: string;
  school: string;
  location: string;
}

export function updateBasicInfo(info: BasicInfo): Promise<unknown> {
  return api.put('/user/profile/basic-info', info);
}

export function updateSocialLinks(links: SocialLinks): Promise<unknown> {
  return api.put('/user/profile/social-links', links);
}

/** 400 "Invalid credentials" when the current password is wrong. */
export function changePassword(currentPassword: string, newPassword: string, confirmPassword: string): Promise<unknown> {
  return api.put('/user/profile/change-password', { currentPassword, newPassword, confirmPassword });
}

export function updateNotificationSettings(settings: NotificationSettings): Promise<unknown> {
  return api.put('/user/profile/settings', settings);
}

/** A data URL; the new picture comes back through the session (the API answers with a message only). */
export function uploadAvatar(image: string, onProgress?: (sent: number) => void): Promise<unknown> {
  return upload('POST', '/images/profile', { image }, onProgress);
}

export function uploadCover(image: string, onProgress?: (sent: number) => void): Promise<unknown> {
  return upload('POST', '/images/background', { image }, onProgress);
}

/** The cover's id ("background/….png"); 404 for a moment after an upload, until the API has saved it. */
export function removeCover(bgImageId: string): Promise<unknown> {
  return api.delete(`/images/background/${encodeURIComponent(bgImageId)}`);
}

/** The people the current user blocked (their profiles answer 404 across the block). */
export async function fetchBlocked(signal?: AbortSignal): Promise<PublicUser[]> {
  const response = await api.get<{ users: PublicUser[] }>('/user/blocked', signal);
  return response.users ?? [];
}
