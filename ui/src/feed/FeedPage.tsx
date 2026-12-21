import { useRef, type ReactNode } from 'react';
import type { FeedKind } from '@/api/posts';
import { describeError } from '@/api/errors';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { Note } from '@/notes/Note';
import { useFeed } from './useFeed';
import styles from './FeedPage.module.css';

interface FeedPageProps {
  kind: FeedKind;
  title: string;
  label?: string;
  /** Shown above the list, such as the inline composer on Home. */
  intro?: ReactNode;
  empty: { title: string; message?: string; action?: ReactNode };
}

/** A chronological feed with explicit Load more, and new notes from others held back until asked for. */
export function FeedPage({ kind, title, label, intro, empty }: FeedPageProps) {
  const { query, posts, waiting, showWaiting } = useFeed(kind);
  const listRef = useRef<HTMLOListElement>(null);

  const onShowWaiting = () => {
    showWaiting();
    window.scrollTo({ top: 0 });
    listRef.current?.focus();
  };

  return (
    <>
      <PageHeader title={title} label={label} />
      {intro}
      <div role="status" aria-live="polite" className={waiting.length ? styles.waiting : undefined}>
        {waiting.length > 0 && (
          <button type="button" className={styles.waitingButton} onClick={onShowWaiting}>
            <Icon name="arrowUp" size={18} />
            {waiting.length === 1 ? 'Show 1 new note' : `Show ${waiting.length} new notes`}
          </button>
        )}
      </div>
      {query.isPending ? (
        <LoadingState label="Loading notes" />
      ) : query.isError && posts.length === 0 ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : posts.length === 0 ? (
        <EmptyState {...empty} />
      ) : (
        <>
          <ol ref={listRef} className={styles.list} aria-label={`${title} notes`} tabIndex={-1}>
            {posts.map((post) => (
              <li key={post._id}>
                <Note post={post} />
              </li>
            ))}
          </ol>
          {query.hasNextPage ? (
            <div className={styles.more}>
              {query.isFetchNextPageError && <p className={styles.inlineError}>{describeError(query.error).title}. Try again.</p>}
              <Button variant="secondary" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                Load more notes
              </Button>
            </div>
          ) : (
            <p className={styles.end}>The first page of the notebook</p>
          )}
        </>
      )}
    </>
  );
}
