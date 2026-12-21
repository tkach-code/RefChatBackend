import { api } from './client';
import { isApiError } from './errors';
import type { CurrentUserResponse, OwnUser } from './types';

/** The signed-in user, or null when there is no valid session. */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<OwnUser | null> {
  try {
    const response = await api.get<CurrentUserResponse>('/currentuser', signal);
    return response.isUser ? response.user : null;
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function signOut(): Promise<void> {
  await api.get('/signout');
}
