// The API's rules for account fields (api/src/features/auth/schemes), checked before sending so that
// mistakes show next to the field without a request.

export const USERNAME_MIN = 4;
export const USERNAME_MAX = 8;
export const PASSWORD_MIN = 4;
export const PASSWORD_MAX = 8;

export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

export function usernameError(value: string): string | undefined {
  const username = value.trim();
  if (!username) {
    return 'Enter a username.';
  }
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return `A username has ${USERNAME_MIN} to ${USERNAME_MAX} characters.`;
  }
  return undefined;
}

export function passwordError(value: string): string | undefined {
  if (!value) {
    return 'Enter a password.';
  }
  if (value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) {
    return `A password has ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`;
  }
  return undefined;
}

export function emailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) {
    return 'Enter your email address.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter an email address like name@example.com.';
  }
  return undefined;
}

export function confirmPasswordError(password: string, confirm: string): string | undefined {
  if (!confirm) {
    return 'Enter the password again.';
  }
  return password === confirm ? undefined : 'The passwords don’t match.';
}

/** Drops the fields without an error, so that `Object.keys(errors).length` says whether the form is valid. */
export function onlyErrors<Field extends string>(errors: Record<Field, string | undefined>): FieldErrors<Field> {
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message)) as FieldErrors<Field>;
}
