import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { PersonSummary } from '@/api/types';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { useCurrentUser } from '@/session/sessionContext';
import { profilePath } from './peopleKeys';
import { rememberPerson, useFollow, useOnline } from './usePeople';
import styles from './People.module.css';

/** An avatar with a green dot when the user is online (the dot is decorative; say "online" in text). */
export function PresenceAvatar({ person, size = 40, online }: { person: PersonSummary; size?: number; online: boolean }) {
  return (
    <span className={styles.presence}>
      <Avatar username={person.username} avatarColor={person.avatarColor} profilePicture={person.profilePicture} size={size} />
      {online && <span className={styles.dot} aria-hidden="true" />}
    </span>
  );
}

/** A person in a list: avatar, name (to the profile), counts when known, and Follow. */
export function PersonRow({ person }: { person: PersonSummary }) {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const online = useOnline().has(`${person._id}`);
  const isMe = `${person._id}` === me._id;
  const counts = [
    person.followersCount !== undefined ? `${person.followersCount} ${person.followersCount === 1 ? 'follower' : 'followers'}` : null,
    person.postsCount !== undefined ? `${person.postsCount} ${person.postsCount === 1 ? 'note' : 'notes'}` : null
  ].filter(Boolean);
  return (
    <li className={styles.row}>
      <PresenceAvatar person={person} online={online} />
      <div className={styles.who}>
        <Link className={styles.name} to={profilePath(person.username)} onClick={() => rememberPerson(queryClient, person)}>
          {person.username}
        </Link>
        <span className={styles.meta}>
          {[online ? 'Online' : null, ...counts].filter(Boolean).join(' · ')}
          {isMe && 'You'}
        </span>
      </div>
      {!isMe && <FollowButton person={person} size="small" />}
    </li>
  );
}

/** Follow, or Following (pressing it unfollows). Says so if the change is refused. */
export function FollowButton({ person, size = 'normal' }: { person: PersonSummary; size?: 'normal' | 'small' }) {
  const { isFollowing, toggle, pending, error } = useFollow(person);
  return (
    <>
      <Button
        variant={isFollowing ? 'secondary' : 'primary'}
        size={size}
        aria-label={`${isFollowing ? 'Following' : 'Follow'} ${person.username}`}
        title={isFollowing ? `Unfollow ${person.username}` : undefined}
        disabled={pending}
        onClick={() => void toggle()}
      >
        {isFollowing ? 'Following' : 'Follow'}
      </Button>
      {error && (
        <span className={styles.followError} role="alert">
          {error}
        </span>
      )}
    </>
  );
}
