import { describe, expect, it } from 'vitest';
import { ApiError, describeError } from '@/api/errors';

describe('describeError', () => {
  it.each([
    [0, 'You’re offline', true],
    [401, 'Your session has ended', false],
    [404, 'Not found', false],
    [413, 'That is too large to send', false],
    [429, 'Too many requests', true],
    [500, 'Something went wrong', true]
  ])('says what status %i means', (status, title, retryable) => {
    expect(describeError(new ApiError(status, 'x'))).toMatchObject({ title, retryable });
  });

  it('passes on the API’s message for a refused action', () => {
    expect(describeError(new ApiError(403, 'You can only delete your own posts')).message).toBe('You can only delete your own posts');
  });

  it('treats an unknown error as a server error', () => {
    expect(describeError(new Error('boom'))).toMatchObject({ title: 'Something went wrong', retryable: true });
  });
});
