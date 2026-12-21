import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { describeError } from '@/api/errors';
import {
  changePassword,
  fetchBlocked,
  removeCover,
  updateBasicInfo,
  updateNotificationSettings,
  updateSocialLinks,
  uploadAvatar,
  uploadCover,
  type BasicInfo
} from '@/api/settings';
import type { NotificationSettings, PublicUser, SocialLinks } from '@/api/types';
import { drawAvatar } from '@/auth/avatar';
import { confirmPasswordError, onlyErrors, passwordError, type FieldErrors } from '@/auth/validation';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { ErrorState } from '@/components/ErrorState';
import { FormAlert } from '@/components/FormAlert';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { TextField } from '@/components/TextField';
import { mediaUrl } from '@/config';
import { userKey } from '@/people/peopleKeys';
import { useBlock } from '@/people/usePeople';
import { SESSION_KEY } from '@/session/queryClient';
import { useCurrentUser, useSession } from '@/session/sessionContext';
import { checkMediaFile, readAsDataUrl } from '@/utils/files';
import { BLOCKED_KEY } from './settingsKeys';
import styles from './Settings.module.css';

/** Settings: one page with persistent headings (design.md, Settings). Each section saves on its own. */
export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="What others see of you, and how RefChat reaches you." />
      <div className={styles.sections}>
        <ProfileSection />
        <SocialSection />
        <PicturesSection />
        <PasswordSection />
        <NotificationsSection />
        <BlockedSection />
      </div>
    </>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.heading}>
        {title}
      </h2>
      {description && <p className={styles.description}>{description}</p>}
      {children}
    </section>
  );
}

type Status = { tone: 'success' | 'error'; message: string } | null;

const failureText = (failure: unknown) => {
  const { title, message } = describeError(failure);
  return `${title}. ${message}`;
};

/** After a change to the user: the session, and the user's own profile when it was read. */
function useUserChanged() {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const { setUser } = useSession();
  return {
    /** The change is known: set it. */
    apply: (fields: Partial<typeof me>) => {
      setUser({ ...me, ...fields });
      void queryClient.invalidateQueries({ queryKey: userKey(me._id) });
    },
    /** The API keeps what changed (a new picture's address): read the session again. */
    reload: () => {
      void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      void queryClient.invalidateQueries({ queryKey: userKey(me._id) });
    }
  };
}

function ProfileSection() {
  const me = useCurrentUser();
  const changed = useUserChanged();
  const [info, setInfo] = useState<BasicInfo>({
    quote: me.quote ?? '',
    work: me.work ?? '',
    school: me.school ?? '',
    location: me.location ?? ''
  });
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const field = (name: keyof BasicInfo) => ({
    value: info[name],
    maxLength: name === 'quote' ? 200 : 100,
    onChange: (event: { target: { value: string } }) => setInfo((current) => ({ ...current, [name]: event.target.value }))
  });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setStatus(null);
    const trimmed: BasicInfo = {
      quote: info.quote.trim(),
      work: info.work.trim(),
      school: info.school.trim(),
      location: info.location.trim()
    };
    try {
      await updateBasicInfo(trimmed);
      changed.apply(trimmed);
      setStatus({ tone: 'success', message: 'Your profile is saved.' });
    } catch (failure) {
      setStatus({ tone: 'error', message: failureText(failure) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Profile" description="Shown on your profile to everyone who can see it.">
      <form className={styles.form} onSubmit={(event) => void save(event)} noValidate>
        <TextField label="Quote" hint="A line about you, shown under your name." multiline rows={2} {...field('quote')} />
        <TextField label="Work" hint="Shown as “Works at …”." {...field('work')} />
        <TextField label="School" hint="Shown as “Studied at …”." {...field('school')} />
        <TextField label="Location" hint="Shown as “Lives in …”." {...field('location')} />
        <FormAlert message={status?.message} tone={status?.tone} />
        <div className={styles.actions}>
          <Button type="submit" busy={saving}>
            Save profile
          </Button>
        </div>
      </form>
    </Section>
  );
}

const SOCIAL: { name: keyof SocialLinks; label: string }[] = [
  { name: 'facebook', label: 'Facebook' },
  { name: 'instagram', label: 'Instagram' },
  { name: 'twitter', label: 'Twitter' },
  { name: 'youtube', label: 'YouTube' }
];

/** Profiles show web addresses only (ProfileHeader): ask for one. */
const linkError = (value: string) =>
  !value.trim() || /^https?:\/\/\S+$/i.test(value.trim()) ? undefined : 'Enter a web address that starts with https://';

function SocialSection() {
  const me = useCurrentUser();
  const changed = useUserChanged();
  const [links, setLinks] = useState<SocialLinks>({
    facebook: me.social?.facebook ?? '',
    instagram: me.social?.instagram ?? '',
    twitter: me.social?.twitter ?? '',
    youtube: me.social?.youtube ?? ''
  });
  const [errors, setErrors] = useState<FieldErrors<keyof SocialLinks>>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const found = onlyErrors({
      facebook: linkError(links.facebook),
      instagram: linkError(links.instagram),
      twitter: linkError(links.twitter),
      youtube: linkError(links.youtube)
    });
    setErrors(found);
    setStatus(null);
    if (Object.keys(found).length) {
      return;
    }
    const trimmed: SocialLinks = {
      facebook: links.facebook.trim(),
      instagram: links.instagram.trim(),
      twitter: links.twitter.trim(),
      youtube: links.youtube.trim()
    };
    setSaving(true);
    try {
      await updateSocialLinks(trimmed);
      changed.apply({ social: trimmed });
      setStatus({ tone: 'success', message: 'Your links are saved.' });
    } catch (failure) {
      setStatus({ tone: 'error', message: failureText(failure) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Social links" description="Web addresses of your pages elsewhere. Leave a field empty to show nothing.">
      <form className={styles.form} onSubmit={(event) => void save(event)} noValidate>
        {SOCIAL.map(({ name, label }) => (
          <TextField
            key={name}
            label={label}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={links[name]}
            error={errors[name]}
            onChange={(event) => setLinks((current) => ({ ...current, [name]: event.target.value }))}
          />
        ))}
        <FormAlert message={status?.message} tone={status?.tone} />
        <div className={styles.actions}>
          <Button type="submit" busy={saving}>
            Save links
          </Button>
        </div>
      </form>
    </Section>
  );
}

function PicturesSection() {
  const me = useCurrentUser();
  const changed = useUserChanged();
  const cover = me.bgImageId ? mediaUrl(me.bgImageId, me.bgImageVersion) : '';
  return (
    <Section
      title="Avatar and cover"
      description="Your avatar shows beside your notes and messages; the cover across the top of your profile."
    >
      <PictureForm
        label="avatar"
        current={<Avatar username={me.username} avatarColor={me.avatarColor} profilePicture={me.profilePicture} size={88} />}
        upload={uploadAvatar}
        onSaved={changed.reload}
        extra={(run) => (
          <Button variant="secondary" onClick={() => void run(drawAvatar(me.username, me.avatarColor))}>
            Use my initial
          </Button>
        )}
      />
      <PictureForm
        label="cover"
        current={
          cover ? <img className={styles.cover} src={cover} alt="Your cover image" /> : <p className={styles.muted}>No cover image.</p>
        }
        upload={uploadCover}
        onSaved={changed.reload}
        remove={me.bgImageId ? () => removeCover(me.bgImageId) : undefined}
      />
    </Section>
  );
}

interface PictureFormProps {
  /** "avatar" or "cover": in the controls' names. */
  label: string;
  current: ReactNode;
  upload: (image: string, onProgress?: (sent: number) => void) => Promise<unknown>;
  onSaved: () => void;
  remove?: () => Promise<unknown>;
  /** More actions, given a way to save a data URL. */
  extra?: (run: (image: string) => Promise<void>) => ReactNode;
}

function PictureForm({ label, current, upload, onSaved, remove, extra }: PictureFormProps) {
  const id = useId();
  const [chosen, setChosen] = useState<{ file: File; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [inputKey, setInputKey] = useState(0);

  const clear = () => {
    if (chosen) {
      URL.revokeObjectURL(chosen.preview);
    }
    setChosen(null);
    setInputKey((key) => key + 1);
  };

  const choose = (file: File | undefined) => {
    setStatus(null);
    if (!file) {
      return;
    }
    const checked = checkMediaFile(file, ['image']);
    if ('error' in checked) {
      setStatus({ tone: 'error', message: checked.error });
      return;
    }
    if (chosen) {
      URL.revokeObjectURL(chosen.preview);
    }
    setChosen({ file, preview: URL.createObjectURL(file) });
  };

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setStatus(null);
    try {
      await work();
      clear();
      onSaved();
      setStatus({ tone: 'success', message: done });
    } catch (failure) {
      setStatus({ tone: 'error', message: failureText(failure) });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const save = (image: string) =>
    run(async () => {
      setProgress(0);
      await upload(image, setProgress);
    }, `Your ${label} is saved.`);

  return (
    <div className={styles.picture}>
      <div className={styles.current}>
        {chosen ? <img className={styles.preview} src={chosen.preview} alt={`Your new ${label}`} /> : current}
      </div>
      <div className={styles.pictureControls}>
        <label className={styles.fileLabel} htmlFor={`${id}-file`}>
          Choose a new {label}
        </label>
        <input
          key={inputKey}
          id={`${id}-file`}
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(event) => choose(event.target.files?.[0])}
        />
        {progress !== null && (
          <div className={styles.progress}>
            <label htmlFor={`${id}-progress`}>Uploading {Math.round(progress * 100)}%</label>
            <progress id={`${id}-progress`} max={1} value={progress} />
          </div>
        )}
        <FormAlert message={status?.message} tone={status?.tone} />
        <div className={styles.actions}>
          {chosen && (
            <>
              <Button busy={busy} onClick={() => void readAsDataUrl(chosen.file).then(save)}>
                Save {label}
              </Button>
              <Button variant="tertiary" disabled={busy} onClick={clear}>
                Cancel
              </Button>
            </>
          )}
          {!chosen && extra?.(save)}
          {!chosen && remove && (
            <Button variant="danger" busy={busy} onClick={() => void run(remove, `Your ${label} is removed.`)}>
              Remove {label}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function PasswordSection() {
  const [fields, setFields] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState<FieldErrors<'current' | 'next' | 'confirm'>>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const set = (name: keyof typeof fields) => (event: { target: { value: string } }) =>
    setFields((current) => ({ ...current, [name]: event.target.value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const found = onlyErrors({
      current: fields.current ? undefined : 'Enter your current password.',
      next: passwordError(fields.next),
      confirm: confirmPasswordError(fields.next, fields.confirm)
    });
    setErrors(found);
    setStatus(null);
    if (Object.keys(found).length) {
      return;
    }
    setSaving(true);
    try {
      await changePassword(fields.current, fields.next, fields.confirm);
      setFields({ current: '', next: '', confirm: '' });
      setStatus({ tone: 'success', message: 'Your password is changed. We’ve emailed you to confirm it.' });
    } catch (failure) {
      if ((failure as { status?: number }).status === 400 && /invalid credentials/i.test((failure as Error).message)) {
        setErrors({ current: 'That isn’t your current password.' });
      } else {
        setStatus({ tone: 'error', message: failureText(failure) });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="Password" description="4 to 8 characters. You stay signed in here.">
      <form className={styles.form} onSubmit={(event) => void save(event)} noValidate>
        <TextField
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={fields.current}
          onChange={set('current')}
          error={errors.current}
        />
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          value={fields.next}
          onChange={set('next')}
          error={errors.next}
        />
        <TextField
          label="New password again"
          type="password"
          autoComplete="new-password"
          value={fields.confirm}
          onChange={set('confirm')}
          error={errors.confirm}
        />
        <FormAlert message={status?.message} tone={status?.tone} />
        <div className={styles.actions}>
          <Button type="submit" busy={saving}>
            Change password
          </Button>
        </div>
      </form>
    </Section>
  );
}

// The API uses these for both: messages decide the email only; the others decide the Activity entry
// and its email together (the comment, reaction and follower services make neither when off).
const EMAILS: { name: keyof NotificationSettings; label: string; hint: string }[] = [
  { name: 'messages', label: 'Messages', hint: 'An email when someone writes to you while you aren’t in the conversation.' },
  { name: 'reactions', label: 'Reactions', hint: 'In Activity and by email, when someone reacts to your note.' },
  { name: 'comments', label: 'Comments', hint: 'In Activity and by email, when someone comments on your note.' },
  { name: 'follows', label: 'New followers', hint: 'In Activity and by email, when someone starts following you.' }
];

function NotificationsSection() {
  const me = useCurrentUser();
  const changed = useUserChanged();
  const id = useId();
  const settings: NotificationSettings = me.notifications ?? { messages: true, reactions: true, comments: true, follows: true };
  const [saving, setSaving] = useState<keyof NotificationSettings | null>(null);
  const [status, setStatus] = useState<Status>(null);

  const toggle = async (name: keyof NotificationSettings, on: boolean) => {
    const next = { ...settings, [name]: on };
    setSaving(name);
    setStatus(null);
    // Shown at once, put back if refused.
    changed.apply({ notifications: next });
    try {
      await updateNotificationSettings(next);
      setStatus({ tone: 'success', message: 'Saved.' });
    } catch (failure) {
      changed.apply({ notifications: settings });
      setStatus({ tone: 'error', message: failureText(failure) });
    } finally {
      setSaving(null);
    }
  };

  return (
    <Section title="Notifications" description="What RefChat tells you about. Messages always arrive in Chat.">
      <ul className={styles.switches}>
        {EMAILS.map(({ name, label, hint }) => (
          <li key={name} className={styles.switchRow}>
            <input
              id={`${id}-${name}`}
              type="checkbox"
              role="switch"
              className={styles.switch}
              checked={settings[name]}
              disabled={saving !== null}
              aria-describedby={`${id}-${name}-hint`}
              onChange={(event) => void toggle(name, event.target.checked)}
            />
            <span>
              <label htmlFor={`${id}-${name}`} className={styles.switchLabel}>
                {label}
              </label>
              <span id={`${id}-${name}-hint`} className={styles.muted}>
                {hint}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div aria-live="polite">{status && <FormAlert message={status.message} tone={status.tone} />}</div>
    </Section>
  );
}

function BlockedSection() {
  const blocked = useQuery({ queryKey: BLOCKED_KEY, queryFn: ({ signal }) => fetchBlocked(signal) });
  let body;
  if (blocked.isPending) {
    body = <LoadingState label="Loading blocked people" />;
  } else if (blocked.isError) {
    body = <ErrorState error={blocked.error} onRetry={() => void blocked.refetch()} />;
  } else if (!blocked.data.length) {
    body = <p className={styles.muted}>You haven’t blocked anyone.</p>;
  } else {
    body = (
      <ul className={styles.blocked} aria-label="Blocked people">
        {blocked.data.map((person) => (
          <BlockedRow key={person._id} person={person} />
        ))}
      </ul>
    );
  }
  return (
    <Section title="Blocked people" description="You and they can’t see each other’s notes, profiles or messages. They aren’t told.">
      {body}
    </Section>
  );
}

function BlockedRow({ person }: { person: PublicUser }) {
  const queryClient = useQueryClient();
  const { unblock, pending, error } = useBlock(person);
  return (
    <li className={styles.blockedRow}>
      <Avatar username={person.username} avatarColor={person.avatarColor} profilePicture={person.profilePicture} size={36} />
      <span className={styles.blockedName}>{person.username}</span>
      <Button
        variant="secondary"
        size="small"
        busy={pending}
        aria-label={`Unblock ${person.username}`}
        onClick={() =>
          void unblock().then((done) => {
            if (done) {
              queryClient.setQueryData<PublicUser[]>(BLOCKED_KEY, (list) => list?.filter((item) => item._id !== person._id));
            }
          })
        }
      >
        Unblock
      </Button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
