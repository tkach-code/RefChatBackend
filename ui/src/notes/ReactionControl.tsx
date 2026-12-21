import { useCallback, useId, useRef, useState } from 'react';
import { REACTION_TYPES, type Post } from '@/api/types';
import { Icon } from '@/components/Icon';
import { useDismiss } from '@/hooks/useDismiss';
import { ReactorsDialog } from './ReactorsDialog';
import { REACTION_NAMES, reactionTotal } from './reactions';
import { useReaction } from './useReaction';
import styles from './Reactions.module.css';

/**
 * React applies Like with one press, or takes the user's reaction back; More reactions opens the six
 * types; the count opens who reacted (design.md, section 6).
 */
export function ReactionControl({ post }: { post: Post }) {
  const { current, choose, pending, error } = useReaction(post);
  const [picking, setPicking] = useState(false);
  const [listing, setListing] = useState(false);
  const pickerId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setPicking(false), []);
  useDismiss(picking, close, rootRef, moreRef);
  const total = reactionTotal(post);
  const countLabel = `${total} ${total === 1 ? 'reaction' : 'reactions'}`;

  return (
    <div className={styles.bar}>
      <div className={styles.group} ref={rootRef}>
        <button
          type="button"
          className={styles.react}
          aria-pressed={!!current}
          aria-disabled={pending}
          title={current ? `Take back your ${REACTION_NAMES[current]}` : 'Like'}
          onClick={() => !pending && void choose(current ?? 'like')}
        >
          <Icon name={current ?? 'like'} size={20} />
          {current ? REACTION_NAMES[current] : 'Like'}
        </button>
        <button
          ref={moreRef}
          type="button"
          className={styles.more}
          aria-label="More reactions"
          title="More reactions"
          aria-expanded={picking}
          aria-controls={pickerId}
          // Not `disabled`: focus comes back here after a choice, and a disabled button would drop it.
          aria-disabled={pending}
          onClick={() => !pending && setPicking((open) => !open)}
        >
          <Icon name="chevronDown" size={16} />
        </button>
        {picking && (
          <div id={pickerId} className={styles.picker} role="group" aria-label="Reactions">
            {REACTION_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                className={styles.choice}
                aria-pressed={current === type}
                onClick={() => {
                  setPicking(false);
                  moreRef.current?.focus();
                  void choose(type);
                }}
              >
                <Icon name={type} size={22} />
                {REACTION_NAMES[type]}
              </button>
            ))}
          </div>
        )}
      </div>
      {total > 0 ? (
        <button type="button" className={styles.count} onClick={() => setListing(true)} aria-haspopup="dialog">
          {countLabel}
        </button>
      ) : (
        <span className={styles.countText}>{countLabel}</span>
      )}
      {listing && <ReactorsDialog post={post} onClose={() => setListing(false)} />}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
