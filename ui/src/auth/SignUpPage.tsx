import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { signUp } from '@/api/auth';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { TextField } from '@/components/TextField';
import { SESSION_KEY } from '@/session/queryClient';
import { AVATAR_COLORS, drawAvatar, MAX_IMAGE_BYTES, readAsDataUrl } from './avatar';
import { FormAlert } from './FormAlert';
import { accountErrorMessage } from './messages';
import { emailError, onlyErrors, passwordError, usernameError, type FieldErrors } from './validation';
import styles from './AuthForm.module.css';

type Field = 'username' | 'email' | 'password' | 'photo';

/**
 * Create an account. The API needs an avatar color and image: the image is the user's initial drawn on
 * the chosen color, unless they upload a photo.
 */
export function SignUpPage() {
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0].value);
  const [photo, setPhoto] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const mutation = useMutation({
    mutationFn: signUp,
    // The session cookie is set: load the new user's own profile, and GuestOnly sends them on.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SESSION_KEY })
  });

  const onPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (!file.type.startsWith('image/')) {
      setErrors((current) => ({ ...current, photo: 'Choose an image file.' }));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((current) => ({ ...current, photo: 'Choose an image of 50 MB or less.' }));
      return;
    }
    setErrors((current) => ({ ...current, photo: undefined }));
    setPhoto(await readAsDataUrl(file));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = onlyErrors<Field>({
      username: usernameError(username),
      email: emailError(email),
      password: passwordError(password),
      photo: undefined
    });
    setErrors(found);
    if (Object.keys(found).length === 0) {
      const name = username.trim();
      mutation.mutate({ username: name, email: email.trim(), password, avatarColor, avatarImage: photo ?? drawAvatar(name, avatarColor) });
    }
  };

  const next = params.get('next');
  return (
    <>
      <PageHeader title="Create an account" description="A small notebook shared with friends." />
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormAlert
          message={mutation.isError ? accountErrorMessage(mutation.error, 'That username or email is already taken.') : undefined}
        />
        <TextField
          label="Username"
          hint="4 to 8 characters. Others see it on your notes."
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={errors.username}
        />
        <TextField
          label="Email"
          hint="For password resets and the notifications you choose. Never shown to others."
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <TextField
          label="Password"
          hint="4 to 8 characters."
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
        />
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Avatar color</legend>
          <div className={styles.swatches}>
            {AVATAR_COLORS.map((color) => (
              <label key={color.value} className={styles.swatch} title={color.name}>
                <input
                  type="radio"
                  name="avatarColor"
                  value={color.value}
                  checked={avatarColor === color.value}
                  onChange={() => setAvatarColor(color.value)}
                  aria-label={color.name}
                />
                <span className={styles.dot} style={{ background: color.value }} aria-hidden="true" />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Avatar</legend>
          <div className={styles.preview}>
            <Avatar
              username={username || '?'}
              avatarColor={avatarColor}
              profilePicture={photo ?? undefined}
              size={56}
              label="Avatar preview"
            />
            <div className={styles.fileRow}>
              <label className={styles.fileLabel}>
                {photo ? 'Choose another photo' : 'Upload a photo'}
                <input className={styles.fileInput} type="file" accept="image/*" onChange={onPhoto} />
              </label>
              {photo && (
                <Button variant="tertiary" onClick={() => setPhoto(null)}>
                  Use my initial instead
                </Button>
              )}
            </div>
          </div>
          <p className={styles.hint}>Without a photo, your avatar is your initial on the color above.</p>
          {errors.photo && (
            <p className={styles.error} role="alert">
              {errors.photo}
            </p>
          )}
        </fieldset>
        <Button type="submit" busy={mutation.isPending}>
          Create account
        </Button>
      </form>
      <div className={styles.links}>
        <p>
          Already have an account? <Link to={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}>Sign in</Link>
        </p>
      </div>
    </>
  );
}
