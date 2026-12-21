import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { fetchReactions } from '@/api/discussion';
import { REACTION_TYPES, type Post, type ReactionType } from '@/api/types';
import { Avatar } from '@/components/Avatar';
import { Dialog } from '@/components/Dialog';
import { ErrorState } from '@/components/ErrorState';
import { Icon } from '@/components/Icon';
import { LoadingState } from '@/components/LoadingState';
import { reactionsKey } from './postCache';
import { REACTION_NAMES } from './reactions';
import styles from './Reactions.module.css';

/** Who reacted to a post, filterable by type. */
export function ReactorsDialog({ post, onClose }: { post: Post; onClose: () => void }) {
  const query = useQuery({ queryKey: reactionsKey(post._id), queryFn: ({ signal }) => fetchReactions(post._id, signal) });
  const [filter, setFilter] = useState<ReactionType | 'all'>('all');
  const reactions = query.data ?? [];
  const shown = filter === 'all' ? reactions : reactions.filter((reaction) => reaction.type === filter);
  const types = REACTION_TYPES.filter((type) => reactions.some((reaction) => reaction.type === type));

  return (
    <Dialog open title="Reactions" onClose={onClose}>
      {query.isPending ? (
        <LoadingState label="Loading reactions" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div className={styles.filters} role="group" aria-label="Show reactions">
            <button type="button" className={styles.filter} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              All {reactions.length}
            </button>
            {types.map((type) => (
              <button key={type} type="button" className={styles.filter} aria-pressed={filter === type} onClick={() => setFilter(type)}>
                {REACTION_NAMES[type]} {reactions.filter((reaction) => reaction.type === type).length}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p>No reactions yet.</p>
          ) : (
            <ul className={styles.people} aria-label="People who reacted">
              {shown.map((reaction) => (
                <li key={`${reaction.username}-${reaction.type}`} className={styles.person}>
                  <Avatar
                    username={reaction.username}
                    avatarColor={reaction.avataColor || '#5c5a52'}
                    profilePicture={reaction.profilePicture}
                    size={32}
                  />
                  <Link className={styles.personName} to={`/people/${encodeURIComponent(reaction.username)}`} onClick={onClose}>
                    {reaction.username}
                  </Link>
                  <span className={styles.personType}>
                    <Icon name={reaction.type as ReactionType} size={18} /> {REACTION_NAMES[reaction.type as ReactionType]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
