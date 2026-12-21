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

export interface SignInData {
  username: string;
  password: string;
}

/** Signs in; the API sets the session cookie and returns the user's own profile. */
export async function signIn(data: SignInData): Promise<OwnUser> {
  const response = await api.post<{ user: OwnUser }>('/signin', data);
  return response.user;
}

export interface SignUpData {
  username: string;
  email: string;
  password: string;
  avatarColor: string;
  /** A data URL: the API requires an avatar image. */
  avatarImage: string;
}

/** Creates the account and signs it in (the API sets the session cookie). */
export async function signUp(data: SignUpData): Promise<void> {
  await api.post('/signup', data);
}

export async function signOut(): Promise<void> {
  await api.get('/signout');
}

export async function requestPasswordReset(email: string): Promise<void> {
  await api.post('/forgot-password', { email });
}

export async function resetPassword(token: string, password: string, confirmPassword: string): Promise<void> {
  await api.post(`/reset-password/${encodeURIComponent(token)}`, { password, confirmPassword });
}
