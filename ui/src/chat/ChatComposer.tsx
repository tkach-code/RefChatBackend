import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { sendMessage } from '@/api/chat';
import { describeError } from '@/api/errors';
import type { PublicUser } from '@/api/types';
import { Button, IconButton } from '@/components/Button';
import { FormAlert } from '@/components/FormAlert';
import { Icon } from '@/components/Icon';
import { useRealtime } from '@/realtime/realtimeContext';
import { checkMediaFile, readAsDataUrl } from '@/utils/files';
import { CONVERSATIONS_KEY, messagesKey } from './chatKeys';
import styles from './Chat.module.css';

interface ChatComposerProps {
  person: PublicUser;
  /** Empty until the first message starts the conversation. */
  conversationId: string;
  /** The other person has this conversation open: the message counts as read. */
  partnerHasOpen: boolean;
  onStarted: (conversationId: string) => void;
}

/**
 * A line that grows to a few lines, a photo, and Send. Enter sends and Shift+Enter adds a line break;
 * the draft stays when sending fails (design.md, Chat). GIFs are shown but not offered (no picker).
 */
export function ChatComposer({ person, conversationId, partnerHasOpen, onStarted }: ChatComposerProps) {
  const queryClient = useQueryClient();
  const { status } = useRealtime();
  const id = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Grow with the text, up to the CSS max-height.
  useLayoutEffect(() => {
    const field = textRef.current;
    if (field) {
      field.style.height = 'auto';
      field.style.height = `${field.scrollHeight}px`;
    }
  }, [text]);

  const choosePhoto = (file: File | undefined) => {
    if (!file) {
      return;
    }
    const checked = checkMediaFile(file, ['image']);
    if ('error' in checked) {
      setError(checked.error);
      return;
    }
    setError(null);
    if (photo) {
      URL.revokeObjectURL(photo.preview);
    }
    setPhoto({ file, preview: URL.createObjectURL(file) });
  };

  const clearPhoto = () => {
    if (photo) {
      URL.revokeObjectURL(photo.preview);
    }
    setPhoto(null);
    if (fileRef.current) {
      fileRef.current.value = '';
    }
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (sending) {
      return;
    }
    const body = text.trim();
    if (!body && !photo) {
      setError('Write a message or add a photo.');
      textRef.current?.focus();
      return;
    }
    setSending(true);
    setError(null);
    try {
      const image = photo ? await readAsDataUrl(photo.file) : undefined;
      if (image) {
        setProgress(0);
      }
      const result = await sendMessage({ conversationId, receiver: person, body, image, isRead: partnerHasOpen }, setProgress);
      setText('');
      clearPhoto();
      if (!conversationId) {
        onStarted(result.conversationId);
      }
      // The `message received` event adds the message; without the live connection, load it.
      if (status !== 'connected') {
        void queryClient.invalidateQueries({ queryKey: messagesKey(person._id) });
        void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      }
      textRef.current?.focus();
    } catch (failure) {
      if ((failure as { status?: number }).status === 403) {
        setError('You can’t message this person.');
        void queryClient.invalidateQueries({ queryKey: messagesKey(person._id) });
      } else {
        const { title, message } = describeError(failure);
        setError(`${title}. ${message}`);
      }
    } finally {
      setSending(false);
      setProgress(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form className={styles.composer} onSubmit={(event) => void send(event)} noValidate aria-label={`Write to ${person.username}`}>
      {photo && (
        <div className={styles.photoPreview}>
          <img src={photo.preview} alt="The photo to send" />
          <IconButton icon="close" label="Remove the photo" onClick={clearPhoto} disabled={sending} />
        </div>
      )}
      {progress !== null && (
        <div className={styles.progress}>
          <label htmlFor={`${id}-progress`}>Uploading {Math.round(progress * 100)}%</label>
          <progress id={`${id}-progress`} max={1} value={progress} />
        </div>
      )}
      <FormAlert message={error ?? undefined} />
      <div className={styles.composerRow}>
        <label className={styles.attach} title="Add a photo">
          <Icon name="attach" size={20} />
          <span className="visually-hidden">Add a photo</span>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="visually-hidden"
            disabled={sending}
            onChange={(event) => choosePhoto(event.target.files?.[0])}
          />
        </label>
        <label htmlFor={`${id}-text`} className="visually-hidden">
          Message {person.username}
        </label>
        <textarea
          id={`${id}-text`}
          ref={textRef}
          className={styles.messageInput}
          rows={1}
          value={text}
          placeholder={`Write to ${person.username}`}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-hint`}
        />
        <Button type="submit" busy={sending}>
          Send
        </Button>
      </div>
      <p id={`${id}-hint`} className="visually-hidden">
        Enter sends; Shift and Enter add a new line.
      </p>
    </form>
  );
}
