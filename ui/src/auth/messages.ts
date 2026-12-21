import { describeError, isApiError } from '@/api/errors';

/**
 * What to say when an account request fails. The API answers "Invalid credentials" (400) without saying
 * which part is wrong, on purpose; other failures (offline, 429 from the gateway, ...) are said by kind.
 */
export function accountErrorMessage(error: unknown, whenRefused: string): string {
  if (isApiError(error) && error.status === 400) {
    return error.message === 'Invalid credentials' ? whenRefused : error.message;
  }
  const { title, message } = describeError(error);
  return `${title}. ${message}`;
}
