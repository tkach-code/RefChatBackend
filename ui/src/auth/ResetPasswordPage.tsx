import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { resetPassword } from '@/api/auth';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { TextField } from '@/components/TextField';
import { FormAlert } from '@/components/FormAlert';
import { accountErrorMessage } from './messages';
import { confirmPasswordError, onlyErrors, passwordError, type FieldErrors } from './validation';
import styles from './AuthForm.module.css';

type Field = 'password' | 'confirmPassword';

/** Choose a new password, from the emailed link: /reset-password?token=... (the API's CLIENT_URL link). */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const mutation = useMutation({ mutationFn: () => resetPassword(token, password, confirmPassword) });

  if (!token) {
    return (
      <>
        <PageHeader title="Choose a new password" />
        <EmptyState
          title="This link is incomplete"
          message="Open the link from the email again, or ask for a new one."
          action={<Link to="/forgot-password">Ask for a new link</Link>}
        />
      </>
    );
  }

  if (mutation.isSuccess) {
    return (
      <>
        <PageHeader title="Password updated" />
        <FormAlert tone="success" message="Your password has been changed. Sign in with the new one." />
        <Link to="/login">Sign in</Link>
      </>
    );
  }

  const expired = mutation.isError && isApiError(mutation.error) && mutation.error.message === 'Reset token has expired.';
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = onlyErrors<Field>({
      password: passwordError(password),
      confirmPassword: confirmPasswordError(password, confirmPassword)
    });
    setErrors(found);
    if (Object.keys(found).length === 0) {
      mutation.mutate();
    }
  };

  return (
    <>
      <PageHeader title="Choose a new password" />
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormAlert
          message={
            expired
              ? 'This link has expired or was already used. Ask for a new one.'
              : mutation.isError
                ? accountErrorMessage(mutation.error, 'The password couldn’t be changed.')
                : undefined
          }
        />
        <TextField
          label="New password"
          hint="4 to 8 characters."
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <TextField
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          error={errors.confirmPassword}
        />
        <Button type="submit" busy={mutation.isPending}>
          Change password
        </Button>
      </form>
      <div className={styles.links}>
        <Link to="/forgot-password">Ask for a new link</Link>
      </div>
    </>
  );
}
