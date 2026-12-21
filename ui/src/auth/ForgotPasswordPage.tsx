import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { requestPasswordReset } from '@/api/auth';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { TextField } from '@/components/TextField';
import { FormAlert } from '@/components/FormAlert';
import { accountErrorMessage } from './messages';
import { emailError } from './validation';
import styles from './AuthForm.module.css';

const SENT = 'If an account uses this address, we’ve sent it a link to choose a new password. The link works for one hour.';

/**
 * Ask for a reset link. The same confirmation shows whether or not the address has an account (the API
 * answers 400 for an unknown one), so the page never tells who has an account.
 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const mutation = useMutation({
    mutationFn: async (address: string) => {
      try {
        await requestPasswordReset(address);
      } catch (caught) {
        if (!(isApiError(caught) && caught.status === 400)) {
          throw caught;
        }
      }
    }
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = emailError(email);
    setError(found);
    if (!found) {
      mutation.mutate(email.trim());
    }
  };

  return (
    <>
      <PageHeader
        title="Forgot password"
        description="Enter the email address of your account, and we’ll send you a link to choose a new password."
      />
      {mutation.isSuccess ? (
        <FormAlert tone="success" message={SENT} />
      ) : (
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <FormAlert message={mutation.isError ? accountErrorMessage(mutation.error, SENT) : undefined} />
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={error}
          />
          <Button type="submit" busy={mutation.isPending}>
            Send reset link
          </Button>
        </form>
      )}
      <div className={styles.links}>
        <Link to="/login">Back to sign in</Link>
      </div>
    </>
  );
}
