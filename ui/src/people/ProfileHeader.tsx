import { useCallback, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { PublicUser } from '@/api/types';
import { Button, IconButton } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { mediaUrl } from '@/config';
import { useDismiss } from '@/hooks/useDismiss';
import { useCurrentUser } from '@/session/sessionContext';
import { profilePath } from './peopleKeys';
import { FollowButton, PresenceAvatar } from './PersonRow';
import { useBlock, useOnline } from './usePeople';
import styles from './Profile.module.css';

const SOCIAL: { key: keyof PublicUser['social']; label: string }[] = [
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'twitter', label: 'Twitter' },
  { key: 'youtube', label: 'YouTube' }
];

/** Only web addresses become links: a profile's text is the user's, never a script. */
function safeUrl(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const count = (value: number | undefined, one: string, many: string) => {
  const n = value ?? 0;
  return (
    <>
      <span className={styles.countNumber}>{n}</span> {n === 1 ? one : many}
    </>
  );
};

/** The notebook cover: cover image, avatar, name, quote, facts, links, counts and actions. */
export function ProfileHeader({ user }: { user: PublicUser }) {
  const me = useCurrentUser();
  const isMe = `${user._id}` === me._id;
  const online = useOnline().has(`${user._id}`);
  const base = profilePath(user.username);
  const facts = [
    user.work && `Works at ${user.work}`,
    user.school && `Studied at ${user.school}`,
    user.location && `Lives in ${user.location}`
  ].filter(Boolean);
  const links = SOCIAL.map((item) => ({ ...item, href: safeUrl(user.social?.[item.key]) })).filter((item) => item.href);

  return (
    <header className={styles.cover}>
      {user.bgImageId ? (
        <img className={styles.coverImage} src={mediaUrl(user.bgImageId, user.bgImageVersion)} alt="" />
      ) : (
        <div className={styles.coverPlain} />
      )}
      <div className={styles.identity}>
        <span className={styles.avatarRing}>
          <PresenceAvatar person={user} size={88} online={online} />
        </span>
        <div className={styles.names}>
          <h1>{user.username}</h1>
          <span className={styles.status}>{isMe ? 'This is you' : online ? 'Online' : 'Offline'}</span>
        </div>
        <div className={styles.actions}>
          {isMe ? (
            <Link to="/settings">Edit profile</Link>
          ) : (
            <>
              <FollowButton person={user} />
              <Link to={`/chat/${encodeURIComponent(user.username)}`}>Message</Link>
              <BlockMenu user={user} />
            </>
          )}
        </div>
      </div>
      {user.quote && <p className={styles.quote}>{user.quote}</p>}
      {facts.length > 0 && (
        <ul className={styles.facts}>
          {facts.map((fact) => (
            <li key={fact as string}>{fact}</li>
          ))}
        </ul>
      )}
      {links.length > 0 && (
        <ul className={styles.facts} aria-label="Elsewhere">
          {links.map((item) => (
            <li key={item.key}>
              <a href={item.href!} rel="noopener noreferrer ugc">
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      )}
      <ul className={styles.counts} aria-label="Counts">
        <li>{count(user.postsCount, 'note', 'notes')}</li>
        <li>
          <Link to={`${base}/followers`}>{count(user.followersCount, 'follower', 'followers')}</Link>
        </li>
        <li>
          {isMe ? (
            <Link to={`${base}/following`}>{count(user.followingCount, 'following', 'following')}</Link>
          ) : (
            count(user.followingCount, 'following', 'following')
          )}
        </li>
      </ul>
    </header>
  );
}

/** More actions: Block, after a confirmation that says what a block does. */
function BlockMenu({ user }: { user: PublicUser }) {
  const navigate = useNavigate();
  const { block, pending, error } = useBlock(user);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, rootRef, triggerRef);

  const onBlock = async () => {
    if (await block()) {
      setConfirming(false);
      navigate('/people', { replace: true, state: { notice: `You blocked ${user.username}. You can unblock them in Settings.` } });
    }
  };

  return (
    <div className={styles.menu} ref={rootRef}>
      <IconButton
        ref={triggerRef}
        icon="more"
        label={`More actions for ${user.username}`}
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
              onClick={() => {
                setOpen(false);
                setConfirming(true);
              }}
            >
              <Icon name="close" size={20} /> Block {user.username}
            </button>
          </li>
        </ul>
      )}
      <Dialog
        open={confirming}
        title={`Block ${user.username}?`}
        onClose={() => setConfirming(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="danger" busy={pending} onClick={() => void onBlock()}>
              Block
            </Button>
          </>
        }
      >
        <p>
          You won’t see each other’s profiles, notes, comments or reactions, and you can’t message each other. Following ends both ways.
          {` ${user.username}`} isn’t told. You can unblock them in Settings.
        </p>
        {error && <p role="alert">{error}</p>}
      </Dialog>
    </div>
  );
}
