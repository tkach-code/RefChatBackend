import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { useBlocker } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { describeError } from '@/api/errors';
import { createNote, updateNote, type NoteInput } from '@/api/posts';
import type { Post, PostPrivacy } from '@/api/types';
import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { FormAlert } from '@/components/FormAlert';
import { Icon } from '@/components/Icon';
import { useRealtime } from '@/realtime/realtimeContext';
import { useCurrentUser } from '@/session/sessionContext';
import { checkMediaFile, MAX_UPLOAD_LABEL, readAsDataUrl, type MediaKind } from '@/utils/files';
import { FEELINGS, PRIVACY_CHOICES, TINTS } from './noteOptions';
import { postKey } from './postCache';
import styles from './NoteComposer.module.css';

interface NoteComposerProps {
  /** The note to edit; none writes a new one. */
  post?: Post;
  /** The short form on Home: the options open once the user starts writing. */
  compact?: boolean;
  onDone?: () => void;
}

interface Chosen {
  file: File;
  kind: MediaKind;
  previewUrl: string;
}

/**
 * Writes or edits a note: text, feeling, tint, who can see it and one photo or video. The draft stays
 * after a failure, a second press can't send twice, and leaving with unsaved text asks first.
 */
export function NoteComposer({ post, compact = false, onDone }: NoteComposerProps) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const { status } = useRealtime();
  const id = useId();
  const editing = !!post;
  const [text, setText] = useState(post?.post ?? '');
  const [feeling, setFeeling] = useState(post?.feelings ?? '');
  const [tint, setTint] = useState(post?.bgColor ?? '');
  const [privacy, setPrivacy] = useState<PostPrivacy>(((post?.privacy as PostPrivacy) || 'Public') as PostPrivacy);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const hasMedia = !!(post?.imgId || post?.videoId);
  const [keepMedia, setKeepMedia] = useState(hasMedia);
  const [opened, setOpened] = useState(!compact);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = editing
    ? text !== post.post ||
      feeling !== post.feelings ||
      tint !== post.bgColor ||
      privacy !== post.privacy ||
      !!chosen ||
      keepMedia !== hasMedia
    : text.trim() !== '' || !!chosen;

  // Leaving with unsaved work asks first: inside the app, and when the tab closes.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !busy && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => () => (chosen ? URL.revokeObjectURL(chosen.previewUrl) : undefined), [chosen]);

  // A feeling or color set elsewhere (older clients) stays a choice when editing.
  const feelings = useMemo(() => (feeling && !FEELINGS.includes(feeling as never) ? [...FEELINGS, feeling] : [...FEELINGS]), [feeling]);
  const tints = useMemo(
    () => (tint && !TINTS.some((item) => item.color === tint) ? [...TINTS, { name: 'Current color', color: tint }] : [...TINTS]),
    [tint]
  );

  const onFile = (file: File | undefined) => {
    setFileError(null);
    if (!file) {
      return;
    }
    const checked = checkMediaFile(file);
    if ('error' in checked) {
      setFileError(checked.error);
      return;
    }
    setChosen({ file, kind: checked.kind, previewUrl: URL.createObjectURL(file) });
  };

  const reset = () => {
    setText('');
    setFeeling('');
    setTint('');
    setPrivacy('Public');
    setChosen(null);
    setOpened(!compact);
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    setFormError(null);
    setNotice(null);
    const keeps = editing && keepMedia && hasMedia;
    if (!text.trim() && !chosen && !keeps && !post?.gifUrl) {
      setFormError('Write something, or add a photo or video.');
      return;
    }
    setBusy(true);
    try {
      const input: NoteInput = {
        post: text,
        feelings: feeling,
        bgColor: tint,
        privacy,
        file: chosen ? { kind: chosen.kind, dataUrl: await readAsDataUrl(chosen.file) } : null,
        keepMedia: keeps
      };
      if (chosen) {
        setProgress(0);
      }
      if (editing) {
        await updateNote(post, input, me.profilePicture, setProgress);
        void queryClient.invalidateQueries({ queryKey: postKey(post._id) });
      } else {
        await createNote(input, me.profilePicture, setProgress);
        // The new note reaches the feeds as a live event; without a connection, reload them.
        if (status !== 'connected') {
          void queryClient.invalidateQueries({ queryKey: ['feed'] });
        }
        reset();
        setNotice('Your note is published.');
      }
      onDone?.();
    } catch (failure) {
      const { title, message } = describeError(failure);
      setFormError(`${title}. ${message} Your note is still here.`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const mediaName = post?.videoId ? 'video' : 'photo';
  const showOptions = opened || dirty;

  return (
    <form className={[styles.sheet, compact ? styles.compact : ''].join(' ')} onSubmit={(event) => void onSubmit(event)} noValidate>
      <label htmlFor={`${id}-text`} className="visually-hidden">
        {editing ? 'Note' : 'What’s on your mind?'}
      </label>
      <textarea
        id={`${id}-text`}
        className={styles.text}
        placeholder="What’s on your mind?"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onFocus={() => setOpened(true)}
      />

      {showOptions && (
        <>
          <div className={styles.attachment}>
            {chosen ? (
              <>
                {chosen.kind === 'image' ? (
                  <img className={styles.preview} src={chosen.previewUrl} alt="The photo you chose" />
                ) : (
                  <video className={styles.preview} src={chosen.previewUrl} controls aria-label="The video you chose" />
                )}
                <div className={styles.attachRow}>
                  <Button variant="tertiary" size="small" icon="close" onClick={() => setChosen(null)}>
                    Remove {chosen.kind === 'image' ? 'photo' : 'video'}
                  </Button>
                </div>
              </>
            ) : (
              <>
                {hasMedia && keepMedia && (
                  <div className={styles.attachRow}>
                    <span className={styles.mediaNote}>The note keeps its {mediaName}.</span>
                    <Button variant="tertiary" size="small" icon="close" onClick={() => setKeepMedia(false)}>
                      Remove {mediaName}
                    </Button>
                  </div>
                )}
                {hasMedia && !keepMedia && (
                  <div className={styles.attachRow}>
                    <span className={styles.mediaNote}>The {mediaName} will be removed.</span>
                    <Button variant="tertiary" size="small" onClick={() => setKeepMedia(true)}>
                      Keep {mediaName}
                    </Button>
                  </div>
                )}
                <div className={styles.attachRow}>
                  <label className={styles.attachButton}>
                    <Icon name="attach" size={20} />
                    {hasMedia ? 'Replace with a photo or video' : 'Add a photo or video'}
                    <input
                      className="visually-hidden"
                      type="file"
                      accept="image/*,video/*"
                      aria-describedby={`${id}-file-hint`}
                      onChange={(event) => {
                        onFile(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  <span id={`${id}-file-hint`} className={styles.mediaNote}>
                    One file, up to {MAX_UPLOAD_LABEL}.
                  </span>
                </div>
              </>
            )}
            {fileError && (
              <p className={styles.fieldError} role="alert">
                {fileError}
              </p>
            )}
          </div>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Feeling</legend>
            <div className={styles.chips}>
              <Chip name={`${id}-feeling`} label="None" checked={feeling === ''} onChange={() => setFeeling('')} />
              {feelings.map((item) => (
                <Chip key={item} name={`${id}-feeling`} label={item} checked={feeling === item} onChange={() => setFeeling(item)} />
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Paper</legend>
            <div className={styles.chips}>
              <Chip name={`${id}-tint`} label="Plain" checked={tint === ''} onChange={() => setTint('')} />
              {tints.map((item) => (
                <Chip
                  key={item.color}
                  name={`${id}-tint`}
                  label={item.name}
                  swatch={item.color}
                  checked={tint === item.color}
                  onChange={() => setTint(item.color)}
                />
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Who can see it</legend>
            <div className={styles.privacy}>
              {PRIVACY_CHOICES.map((choice) => (
                <label key={choice.value} className={styles.privacyChoice}>
                  <input
                    type="radio"
                    name={`${id}-privacy`}
                    value={choice.value}
                    checked={privacy === choice.value}
                    onChange={() => setPrivacy(choice.value)}
                    aria-labelledby={`${id}-${choice.value}-label`}
                    aria-describedby={`${id}-${choice.value}`}
                  />
                  <span id={`${id}-${choice.value}-label`}>{choice.label}</span>
                  <span id={`${id}-${choice.value}`} className={styles.privacyHint}>
                    {choice.description}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {progress !== null && (
        <div className={styles.progress}>
          <label htmlFor={`${id}-progress`}>Uploading {Math.round(progress * 100)}%</label>
          <progress id={`${id}-progress`} max={1} value={progress} />
        </div>
      )}
      <FormAlert message={formError ?? undefined} />
      <FormAlert message={notice ?? undefined} tone="success" />

      <div className={styles.actions}>
        {editing && (
          <Button variant="secondary" onClick={() => onDone?.()} disabled={busy}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="accent" busy={busy}>
          {editing ? 'Save changes' : 'Publish'}
        </Button>
      </div>

      <Dialog
        open={blocker.state === 'blocked'}
        title={editing ? 'Leave without saving?' : 'Leave without publishing?'}
        onClose={() => blocker.reset?.()}
        actions={
          <>
            <Button variant="secondary" onClick={() => blocker.reset?.()}>
              Keep writing
            </Button>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              Discard
            </Button>
          </>
        }
      >
        <p>{editing ? 'Your changes will be lost.' : 'What you wrote will be lost.'}</p>
      </Dialog>
    </form>
  );
}

function Chip({
  name,
  label,
  checked,
  onChange,
  swatch
}: {
  name: string;
  label: string;
  checked: boolean;
  onChange: () => void;
  swatch?: string;
}) {
  return (
    <label className={styles.chip}>
      <input className={styles.chipInput} type="radio" name={name} checked={checked} onChange={onChange} />
      {swatch && <span className={styles.swatch} style={{ background: swatch }} aria-hidden="true" />}
      {label}
    </label>
  );
}
