import { describe, expect, it } from 'vitest';
import { fullDate, relativeTime } from '@/utils/time';

const now = new Date(2026, 11, 21, 14, 0);

describe('relativeTime', () => {
  it('is relative while recent, then names the day', () => {
    expect(relativeTime(new Date(2026, 11, 21, 13, 59, 30), now)).toBe('Just now');
    expect(relativeTime(new Date(2026, 11, 21, 13, 55), now)).toBe('5 min ago');
    expect(relativeTime(new Date(2026, 11, 21, 9, 0), now)).toBe('5 h ago');
    expect(relativeTime(new Date(2026, 11, 20, 23, 0), now)).toBe('Yesterday');
    expect(relativeTime(new Date(2026, 11, 12, 10, 0), now)).toBe('12 Dec');
    expect(relativeTime(new Date(2025, 11, 12, 10, 0), now)).toBe('12 Dec 2025');
    expect(relativeTime('not a date', now)).toBe('');
  });

  it('gives the full date for titles', () => {
    expect(fullDate(new Date(2026, 11, 21, 14, 5))).toBe('21 December 2026 at 14:05');
  });
});
