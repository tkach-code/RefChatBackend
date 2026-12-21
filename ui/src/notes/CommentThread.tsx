import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addComment, fetchCommenters, fetchComments } from '@/api/discussion';
import { describeError } from '@/api/errors';
import type { Post } from '@/api/types';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { ErrorState } from '@/components/ErrorState';
import { FormAlert } from '@/components/FormAlert';
import { LoadingState } from '@/components/LoadingState';
import { TextField } from '@/components/TextField';
import { useRealtime } from '@/realtime/realtimeContext';
import { useCurrentUser } from '@/session/sessionContext';
import { fullDate, isoDate, relativeTime } from '@/utils/time';
import { commentedBy } from './commentedBy';
import { changePost, commentersKey, commentsKey } from './postCache';
import styles from './Comments.module.css';

/**
 * A note's comments, oldest first, and a form to add one. Comments from others arrive live and are
 * appended, so the reader's place doesn't move. Comments have no edit or delete in the API.
 */
export function CommentThread({ post }: { post: Post }) {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const { socket } = useRealtime();
  const location = useLocation();
  const headingId = useId();
  const comments = useQuery({ queryKey: commentsKey(post._id), queryFn: ({ signal }) => fetchComments(post._id, signal) });
  const commenters = useQuery({ queryKey: commentersKey(post._id), queryFn: ({ signal }) => fetchCommenters(post._id, signal) });
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();

  // Arriving from a note's "N comments" link: bring the comments into view once they are there.
  const loaded = comments.isSuccess;
  useEffect(() => {
    if (loaded && location.hash === '#comments') {
      document.getElementById('comments')?.scrollIntoView();
    }
  }, [loaded, location.hash]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) {
      return;
    }
    setError(null);
    if (!text.trim()) {
      setFieldError('Write a comment first.');
      return;
    }
    setFieldError(undefined);
    setSending(true);
    try {
      await addComment(post._id, text, me.profilePicture);
      // Tell the others who see the note; the server passes it on as `update comment`.
      socket?.emit('comment', {
        postId: post._id,
        comment: text,
        username: me.username,
        avatarColor: me.avatarColor,
        profilePicture: me.profilePicture
      });
      changePost(queryClient, post._id, (item) => ({ ...item, commentsCount: (item.commentsCount || 0) + 1 }));
      setText('');
      void queryClient.invalidateQueries({ queryKey: commentsKey(post._id) });
      void queryClient.invalidateQueries({ queryKey: commentersKey(post._id) });
    } catch (failure) {
      const { title, message } = describeError(failure);
      setError(`${title}. ${message} Your comment is still here.`);
    } finally {
      setSending(false);
    }
  };

  return (
    <section id="comments" className={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId}>Comments</h2>
      {commenters.data && commenters.data.names.length > 0 && <p className={styles.commenters}>{commentedBy(commenters.data.names)}</p>}
      {comments.isPending ? (
        <LoadingState label="Loading comments" />
      ) : comments.isError ? (
        <ErrorState error={comments.error} onRetry={() => void comments.refetch()} />
      ) : comments.data.length === 0 ? (
        <p className={styles.commenters}>No comments yet.</p>
      ) : (
        <ol className={styles.list} aria-label="Comments" aria-live="polite">
          {comments.data.map((comment) => (
            <li key={comment._id} className={styles.comment}>
              <Avatar username={comment.username} avatarColor={comment.avatarColor} profilePicture={comment.profilePicture} size={32} />
              <div className={styles.byline}>
                <Link className={styles.author} to={`/people/${encodeURIComponent(comment.username)}`}>
                  {comment.username}
                </Link>
                {comment.createdAt && (
                  <time className={styles.time} dateTime={isoDate(comment.createdAt)} title={fullDate(comment.createdAt)}>
                    {relativeTime(comment.createdAt)}
                  </time>
                )}
              </div>
              <p className={styles.text}>{comment.comment}</p>
            </li>
          ))}
        </ol>
      )}
      <form className={styles.form} onSubmit={(event) => void onSubmit(event)} noValidate>
        <TextField
          label="Add a comment"
          multiline
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
          error={fieldError}
        />
        <FormAlert message={error ?? undefined} />
        <div className={styles.formActions}>
          <Button type="submit" busy={sending}>
            Comment
          </Button>
        </div>
      </form>
    </section>
  );
}
