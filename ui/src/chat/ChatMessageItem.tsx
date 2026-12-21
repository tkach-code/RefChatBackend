import { useCallback, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { deleteMessage, reactToMessage, type DeleteType } from '@/api/chat';
import { describeError } from '@/api/errors';
import { REACTION_TYPES, type ChatMessage, type ReactionType } from '@/api/types';
import { Button, IconButton } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { useDismiss } from '@/hooks/useDismiss';
import { REACTION_NAMES } from '@/notes/reactions';
import { useCurrentUser } from '@/session/sessionContext';
import { isDeletedFor, isMine, otherParty } from './chatCache';
import { messagesKey } from './chatKeys';
import { applyMessage } from './useChat';
import styles from './Chat.module.css';

const clock = (value: string) => new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/**
 * One message: who and when (hidden visually when it continues the one before), its text, GIF and
 * image, reactions, and the actions: React, and on one's own messages Delete for me and Delete for
 * everyone (after a confirmation: the API has no undo).
 */
export function ChatMessageItem({ message, continued, read }: { message: ChatMessage; continued: boolean; read: boolean }) {
  const me = useCurrentUser();
  const mine = isMine(message, me._id);
  const deleted = isDeletedFor(message, me._id);
  const sender = mine ? 'You' : message.senderUsername;
  const [error, setError] = useState<string | null>(null);

  return (
    <li className={[styles.message, mine ? styles.mine : styles.theirs, continued ? styles.continued : ''].join(' ')}>
      <p className={continued ? 'visually-hidden' : styles.messageMeta}>
        <span className={styles.sender}>{sender}</span> <time dateTime={message.createdAt}>{clock(message.createdAt)}</time>
      </p>
      {deleted ? (
        <p className={styles.deleted}>Message deleted</p>
      ) : (
        <>
          {message.body && <p className={styles.body}>{message.body}</p>}
          {message.gifUrl && <img className={styles.media} src={message.gifUrl} alt={`GIF from ${sender}`} loading="lazy" />}
          {message.selectedImage && (
            <a href={message.selectedImage} target="_blank" rel="noreferrer" className={styles.mediaLink}>
              <img className={styles.media} src={message.selectedImage} alt={`Photo from ${sender}, open full size`} loading="lazy" />
            </a>
          )}
          {message.reaction?.length > 0 && (
            <ul className={styles.reactions} aria-label="Reactions">
              {message.reaction.map((reaction) => (
                <li key={reaction.senderName} className={styles.reaction}>
                  <Icon name={reaction.type} size={16} />
                  <span>
                    {REACTION_NAMES[reaction.type] ?? reaction.type} from{' '}
                    {reaction.senderName === me.username ? 'you' : reaction.senderName}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className={styles.messageActions}>
            <MessageReactions message={message} onError={setError} />
            {mine && <MessageMenu message={message} onError={setError} />}
          </div>
        </>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {read && <p className={styles.read}>Read</p>}
    </li>
  );
}

const errorText = (failure: unknown) => {
  const { title, message } = describeError(failure);
  return `${title}. ${message}`;
};

function MessageReactions({ message, onError }: { message: ChatMessage; onError: (error: string | null) => void }) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const pickerId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);
  const current = message.reaction?.find((reaction) => reaction.senderName === me.username)?.type;

  const choose = async (type: ReactionType) => {
    setOpen(false);
    triggerRef.current?.focus();
    const remove = current === type;
    const partnerId = otherParty(message, me._id)._id;
    const before = queryClient.getQueryData<ChatMessage[]>(messagesKey(partnerId));
    // Shown at once; the `message reaction` event brings the API's copy.
    const others = (message.reaction ?? []).filter((reaction) => reaction.senderName !== me.username);
    applyMessage(queryClient, { ...message, reaction: remove ? others : [...others, { senderName: me.username, type }] }, me._id, {
      conversation: false
    });
    setPending(true);
    onError(null);
    try {
      await reactToMessage(message, type, remove ? 'remove' : 'add');
    } catch (failure) {
      queryClient.setQueryData(messagesKey(partnerId), before);
      onError(errorText(failure));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={styles.menuRoot} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.actionButton}
        aria-expanded={open}
        aria-controls={pickerId}
        disabled={pending}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={current ?? 'like'} size={16} />
        React
      </button>
      {open && (
        <div id={pickerId} className={styles.picker} role="group" aria-label="Reactions">
          {REACTION_TYPES.map((type) => (
            <button key={type} type="button" className={styles.choice} aria-pressed={current === type} onClick={() => void choose(type)}>
              <Icon name={type} size={20} />
              {REACTION_NAMES[type]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageMenu({ message, onError }: { message: ChatMessage; onError: (error: string | null) => void }) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);

  const remove = async (type: DeleteType) => {
    setDeleting(true);
    onError(null);
    setDialogError(null);
    try {
      await deleteMessage(message, type);
      setConfirming(false);
      // The `message deleted` event brings the same; this shows it without the live connection.
      applyMessage(
        queryClient,
        { ...message, deleteForMe: true, deleteForEveryone: type === 'deleteForEveryone' || message.deleteForEveryone },
        me._id,
        { conversation: false }
      );
    } catch (failure) {
      (type === 'deleteForEveryone' ? setDialogError : onError)(errorText(failure));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={styles.menuRoot} ref={rootRef}>
      <IconButton
        ref={triggerRef}
        icon="more"
        label="Message actions"
        className={styles.moreButton}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      />
      {open && (
        <ul id={panelId} className={styles.panel}>
          <li>
            <button
              type="button"
              className={styles.item}
              disabled={deleting}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
                void remove('deleteForMe');
              }}
            >
              <Icon name="trash" size={18} /> Delete for me
            </button>
          </li>
          <li>
            <button
              type="button"
              className={[styles.item, styles.danger].join(' ')}
              onClick={() => {
                setOpen(false);
                setConfirming(true);
              }}
            >
              <Icon name="trash" size={18} /> Delete for everyone
            </button>
          </li>
        </ul>
      )}
      <Dialog
        open={confirming}
        title="Delete this message for everyone?"
        onClose={() => setConfirming(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" busy={deleting} onClick={() => void remove('deleteForEveryone')}>
              Delete for everyone
            </Button>
          </>
        }
      >
        <p>You both will see “Message deleted” in its place. This can’t be undone.</p>
        {dialogError && <p role="alert">{dialogError}</p>}
      </Dialog>
    </div>
  );
}
