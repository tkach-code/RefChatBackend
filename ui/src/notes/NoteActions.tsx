import { useCallback, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { describeError } from '@/api/errors';
import { deleteNote } from '@/api/posts';
import type { Post } from '@/api/types';
import { Button, IconButton } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { useDismiss } from '@/hooks/useDismiss';
import { dropPost, postKey } from './postCache';
import styles from './NoteActions.module.css';

/** The author's actions on their note: Edit, and Delete after a confirmation (the API has no undo). */
export function NoteActions({ post, onDeleted }: { post: Post; onDeleted?: () => void }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);

  const onDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await deleteNote(post._id);
      setConfirming(false);
      onDeleted?.();
      dropPost(queryClient, post._id);
      queryClient.removeQueries({ queryKey: postKey(post._id) });
    } catch (failure) {
      const { title, message } = describeError(failure);
      setError(`${title}. ${message}`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={styles.menu} ref={rootRef}>
      <IconButton
        ref={triggerRef}
        icon="more"
        label="Note actions"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      />
      {open && (
        <ul id={panelId} className={styles.panel}>
          <li>
            <Link className={styles.item} to={`/notes/${post._id}/edit`}>
              <Icon name="edit" size={20} /> Edit
            </Link>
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
              <Icon name="trash" size={20} /> Delete
            </button>
          </li>
        </ul>
      )}
      <Dialog
        open={confirming}
        title="Delete this note?"
        onClose={() => setConfirming(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" busy={deleting} onClick={() => void onDelete()}>
              Delete note
            </Button>
          </>
        }
      >
        <p>The note, its reactions and comments will be gone for everyone. This can’t be undone.</p>
        {error && <p role="alert">{error}</p>}
      </Dialog>
    </div>
  );
}
