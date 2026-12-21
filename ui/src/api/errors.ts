import { MAX_UPLOAD_LABEL } from '@/utils/files';

/** A failed request to the API: the HTTP status (0 when the gateway was not reached) and the API's message. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

export interface ErrorDescription {
  title: string;
  message: string;
  /** Whether trying the same thing again can help. */
  retryable: boolean;
}

/** What to tell the user about a failure, by kind (design.md, section 7). */
export function describeError(error: unknown): ErrorDescription {
  const status = isApiError(error) ? error.status : -1;
  const apiMessage = isApiError(error) ? error.message : '';
  if (status === 0) {
    // fetch says only "network error". With a connection, the gateway refused the request in a way the
    // browser hides (a rate-limited CORS preflight) or the server is down: neither is "offline".
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { title: 'You’re offline', message: 'Check your connection, then try again.', retryable: true };
    }
    return { title: 'The server didn’t respond', message: 'It may be busy. Try again in a minute.', retryable: true };
  }
  if (status === 401) {
    return { title: 'Your session has ended', message: 'Sign in again to continue.', retryable: false };
  }
  if (status === 403) {
    return { title: 'You can’t do that', message: apiMessage || 'This action isn’t allowed.', retryable: false };
  }
  if (status === 404) {
    return { title: 'Not found', message: 'We couldn’t find this. It may have been deleted.', retryable: false };
  }
  if (status === 413) {
    return {
      title: 'That is too large to send',
      message: `Files can be up to ${MAX_UPLOAD_LABEL}; other requests up to 1 MB.`,
      retryable: false
    };
  }
  if (status === 429) {
    return { title: 'Too many requests', message: 'Wait a minute, then try again.', retryable: true };
  }
  if (status >= 400 && status < 500) {
    return { title: 'Something isn’t right', message: apiMessage || 'Check what you entered, then try again.', retryable: false };
  }
  return { title: 'Something went wrong', message: 'Try again in a moment.', retryable: true };
}
