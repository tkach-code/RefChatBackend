import { api } from './client';
import type { AppNotification } from './types';

const id = encodeURIComponent;

/** The current user's notifications (from people across a block left out), in no set order. */
export async function fetchNotifications(signal?: AbortSignal): Promise<AppNotification[]> {
  const response = await api.get<{ notifications: AppNotification[] }>('/notifications', signal);
  return response.notifications ?? [];
}

export function markNotificationRead(notificationId: string): Promise<unknown> {
  return api.put(`/notification/${id(notificationId)}`);
}

export function deleteNotification(notificationId: string): Promise<unknown> {
  return api.delete(`/notification/${id(notificationId)}`);
}
