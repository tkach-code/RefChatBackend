import { NavLink } from 'react-router';
import { Icon } from '@/components/Icon';
import { UnreadBadge } from './UnreadBadge';
import { useCurrentUser } from '@/session/sessionContext';
import { indexItems } from './navigation';
import styles from './NotebookIndex.module.css';

/** The left navigation, styled as a notebook's index. NavLink marks the current page with aria-current. */
export function NotebookIndex() {
  const user = useCurrentUser();
  return (
    <nav className={styles.index} aria-labelledby="notebook-index">
      <h2 id="notebook-index" className={styles.heading}>
        Index
      </h2>
      <ul className={styles.list}>
        {indexItems(user.username).map((item) => (
          <li key={item.to}>
            <NavLink to={item.to} end={item.end} className={styles.link}>
              <Icon name={item.icon} size={20} />
              {item.label}
              {item.unread && <UnreadBadge kind={item.unread} />}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
