import { Link } from 'react-router';
import type { Post } from '@/api/types';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { inkReadableOn } from '@/utils/color';
import { fullDate, isoDate, relativeTime } from '@/utils/time';
import { NoteMedia } from './NoteMedia';
import { reactionTotal } from './reactions';
import styles from './Note.module.css';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A note in a list or on its own page: who, when, for whom, the text and media, and the counts. */
export function Note({ post, headingLevel = 2 }: { post: Post; headingLevel?: 2 | 3 }) {
  const Heading = `h${headingLevel}` as const;
  const headingId = `note-${post._id}`;
  const profile = `/people/${encodeURIComponent(post.username)}`;
  const tinted = !!post.bgColor && inkReadableOn(post.bgColor);
  const reactions = reactionTotal(post);
  return (
    <article className={styles.note} aria-labelledby={headingId}>
      {post.bgColor && <span className={styles.tab} style={{ background: post.bgColor }} aria-hidden="true" />}
      <header className={styles.header}>
        <Avatar username={post.username} avatarColor={post.avatarColor} profilePicture={post.profilePicture} size={40} />
        <div className={styles.byline}>
          <Heading id={headingId} className="visually-hidden">
            Note by {post.username}
          </Heading>
          <Link className={styles.author} to={profile}>
            {post.username}
          </Link>
          <span className={styles.meta}>
            <Link className={styles.time} to={`/notes/${post._id}`} title={fullDate(post.createdAt)}>
              <time dateTime={isoDate(post.createdAt)}>{relativeTime(post.createdAt)}</time>
            </Link>
            <PrivacyMark privacy={post.privacy} />
          </span>
        </div>
      </header>
      {post.feelings && <p className={styles.feeling}>feeling {post.feelings}</p>}
      {post.post && (
        <p className={[styles.body, tinted ? styles.tinted : ''].join(' ')} style={tinted ? { background: post.bgColor } : undefined}>
          {post.post}
        </p>
      )}
      <NoteMedia post={post} />
      <footer className={styles.footer}>
        <span className={styles.count}>
          <Icon name="stamp" size={18} /> {plural(reactions, 'reaction', 'reactions')}
        </span>
        <span className={styles.count}>
          <Icon name="comment" size={18} /> {plural(post.commentsCount || 0, 'comment', 'comments')}
        </span>
      </footer>
    </article>
  );
}

/** Followers and Private posts carry a labelled icon; Public needs none (design.md, section 6). */
function PrivacyMark({ privacy }: { privacy: string }) {
  if (privacy !== 'Followers' && privacy !== 'Private') {
    return null;
  }
  const label = privacy === 'Followers' ? 'Followers only' : 'Only you';
  return (
    <span className={styles.privacy} title={label}>
      <Icon name={privacy === 'Followers' ? 'followers' : 'lock'} size={14} />
      <span className="visually-hidden">{label}</span>
    </span>
  );
}
