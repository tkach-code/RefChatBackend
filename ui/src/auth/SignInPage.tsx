import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { signIn } from '@/api/auth';
import { Button } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { TextField } from '@/components/TextField';
import { useSession } from '@/session/sessionContext';
import { FormAlert } from '@/components/FormAlert';
import { accountErrorMessage } from './messages';
import { onlyErrors, passwordError, usernameError, type FieldErrors } from './validation';
import styles from './AuthForm.module.css';

type Field = 'username' | 'password';

/** Sign in. Once signed in, GuestOnly sends the user on to `next` (where they were going) or Home. */
export function SignInPage() {
  const { setUser } = useSession();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const mutation = useMutation({ mutationFn: signIn, onSuccess: setUser });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = onlyErrors<Field>({ username: usernameError(username), password: passwordError(password) });
    setErrors(found);
    if (Object.keys(found).length === 0) {
      mutation.mutate({ username: username.trim(), password });
    }
  };

  const next = params.get('next');
  const signupLink = next ? `/signup?next=${encodeURIComponent(next)}` : '/signup';
  return (
    <>
      <PageHeader title="Sign in" description="Welcome back to your notebook." />
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormAlert message={mutation.isError ? accountErrorMessage(mutation.error, 'The username or password is incorrect.') : undefined} />
        <TextField
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={errors.username}
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <Button type="submit" busy={mutation.isPending}>
          Sign in
        </Button>
      </form>
      <div className={styles.links}>
        <Link to="/forgot-password">Forgot your password?</Link>
        <p>
          New to RefChat? <Link to={signupLink}>Create an account</Link>
        </p>
      </div>
    </>
  );
}
