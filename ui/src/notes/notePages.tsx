import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { fetchMyReaction } from '@/api/discussion';
import { isApiError } from '@/api/errors';
import { fetchPost } from '@/api/posts';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { useCurrentUser } from '@/session/sessionContext';
import { CommentThread } from './CommentThread';
import { Note } from './Note';
import { NoteComposer } from './NoteComposer';
import { postKey } from './postCache';
import { useReaction } from './useReaction';
import type { Post } from '@/api/types';

/** The API answers 404 both for a deleted note and for one hidden from this user: say neither. */
function Unavailable() {
  return (
    <EmptyState
      title="This note isn’t available"
      message="It may have been deleted, or it isn’t shared with you."
      action={<Link to="/">Back to your notebook</Link>}
    />
  );
}

function usePost(postId: string) {
  return useQuery({ queryKey: postKey(postId), queryFn: ({ signal }) => fetchPost(postId, signal) });
}

export function NotePage() {
  const { postId = '' } = useParams();
  const navigate = useNavigate();
  const query = usePost(postId);
  return (
    <>
      <PageHeader title="Note" />
      {query.isPending ? (
        <LoadingState label="Loading the note" />
      ) : query.isError ? (
        isApiError(query.error) && query.error.status === 404 ? (
          <Unavailable />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : (
        <>
          <KnownReaction post={query.data} />
          <Note post={query.data} detail onDeleted={() => navigate('/', { replace: true })} />
          <CommentThread post={query.data} />
        </>
      )}
    </>
  );
}

/** On a note's page, the user's reaction is read from the cache (current), not the database. */
function KnownReaction({ post }: { post: Post }) {
  const me = useCurrentUser();
  const { setKnown } = useReaction(post);
  const known = useQuery({
    queryKey: ['myReaction', post._id],
    queryFn: ({ signal }) => fetchMyReaction(post._id, me.username, signal),
    staleTime: 0,
    gcTime: 0
  });
  const value = known.data;
  useEffect(() => {
    if (value !== undefined) {
      setKnown(value);
    }
    // Only when the read answers, not on every reaction change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return null;
}

export function NewNotePage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title="Write a note" />
      <NoteComposer onDone={() => navigate('/')} />
    </>
  );
}

export function EditNotePage() {
  const { postId = '' } = useParams();
  const navigate = useNavigate();
  const me = useCurrentUser();
  const query = usePost(postId);
  const back = () => navigate(`/notes/${postId}`, { replace: true });
  return (
    <>
      <PageHeader title="Edit note" />
      {query.isPending ? (
        <LoadingState label="Loading the note" />
      ) : query.isError ? (
        isApiError(query.error) && query.error.status === 404 ? (
          <Unavailable />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : `${query.data.userId}` !== me._id ? (
        <EmptyState title="You can only edit your own notes" action={<Link to={`/notes/${postId}`}>Back to the note</Link>} />
      ) : (
        <NoteComposer key={query.data._id} post={query.data} onDone={back} />
      )}
    </>
  );
}
