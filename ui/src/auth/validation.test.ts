import { describe, expect, it } from 'vitest';
import { confirmPasswordError, emailError, onlyErrors, passwordError, usernameError } from '@/auth/validation';

describe('account field rules', () => {
  it('takes usernames and passwords of 4 to 8 characters, as the API does', () => {
    expect(usernameError('')).toBe('Enter a username.');
    expect(usernameError('abc')).toMatch(/4 to 8/);
    expect(usernameError(' mira ')).toBeUndefined();
    expect(usernameError('ninechars')).toMatch(/4 to 8/);
    expect(passwordError('qwerty1')).toBeUndefined();
    expect(passwordError('123456789')).toMatch(/4 to 8/);
  });

  it('checks the email address and the repeated password', () => {
    expect(emailError('mira@example.com')).toBeUndefined();
    expect(emailError('mira@')).toMatch(/like name@example.com/);
    expect(confirmPasswordError('abcd', 'abce')).toBe('The passwords don’t match.');
    expect(confirmPasswordError('abcd', 'abcd')).toBeUndefined();
  });

  it('keeps only the fields with an error', () => {
    expect(onlyErrors({ username: undefined, password: 'Enter a password.' })).toEqual({ password: 'Enter a password.' });
  });
});
