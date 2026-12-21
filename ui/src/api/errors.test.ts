import { describe, expect, it, vi } from 'vitest';
import { ApiError, describeError } from '@/api/errors';

describe('describeError', () => {
  it.each([
    [0, 'The server didn’t respond', true],
    [401, 'Your session has ended', false],
    [404, 'Not found', false],
    [413, 'That is too large to send', false],
    [429, 'Too many requests', true],
    [500, 'Something went wrong', true]
  ])('says what status %i means', (status, title, retryable) => {
    expect(describeError(new ApiError(status, 'x'))).toMatchObject({ title, retryable });
  });

  it('says offline only when the browser has no connection', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(describeError(new ApiError(0, 'x'))).toMatchObject({ title: 'You’re offline', retryable: true });
  });

  it('passes on the API’s message for a refused action', () => {
    expect(describeError(new ApiError(403, 'You can only delete your own posts')).message).toBe('You can only delete your own posts');
  });

  it('treats an unknown error as a server error', () => {
    expect(describeError(new Error('boom'))).toMatchObject({ title: 'Something went wrong', retryable: true });
  });
});
