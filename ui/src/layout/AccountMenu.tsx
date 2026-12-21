import { useCallback, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { useDismiss } from '@/hooks/useDismiss';
import { useCurrentUser, useSession } from '@/session/sessionContext';
import styles from './AccountMenu.module.css';

/** The account button and its list: Profile, Settings, Sign out. A disclosure: Escape or a click outside closes it. */
export function AccountMenu() {
  const user = useCurrentUser();
  const { signOut } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  // Close when the page changes.
  const [shownAt, setShownAt] = useState(location.key);
  if (shownAt !== location.key) {
    setShownAt(location.key);
    setOpen(false);
  }

  useDismiss(open, close, rootRef, triggerRef);

  const onSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className={styles.menu} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-label={`${user.username}, account menu`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar username={user.username} avatarColor={user.avatarColor} profilePicture={user.profilePicture} size={32} />
        <span className={styles.name} aria-hidden="true">
          {user.username}
        </span>
        <Icon name="chevronDown" size={16} />
      </button>
      {open && (
        <ul id={panelId} className={styles.panel}>
          <li>
            <Link className={styles.item} to={`/people/${encodeURIComponent(user.username)}`}>
              <Icon name="profile" size={20} /> Profile
            </Link>
          </li>
          <li>
            <Link className={styles.item} to="/settings">
              <Icon name="settings" size={20} /> Settings
            </Link>
          </li>
          <li className={styles.separator} role="separator" />
          <li>
            <button type="button" className={styles.item} onClick={onSignOut} disabled={signingOut} aria-busy={signingOut || undefined}>
              <Icon name="signOut" size={20} /> Sign out
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
