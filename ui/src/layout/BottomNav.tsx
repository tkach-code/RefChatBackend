import { NavLink } from 'react-router';
import { Icon } from '@/components/Icon';
import { UnreadBadge } from './UnreadBadge';
import { bottomItems } from './navigation';
import styles from './BottomNav.module.css';

/** Phones only: Home, Search, Write, Chat and Activity at the bottom of the screen. */
export function BottomNav() {
  return (
    <nav className={styles.nav} aria-label="Main">
      <ul className={styles.list}>
        {bottomItems.map((item) => (
          <li key={item.to}>
            <NavLink to={item.to} end={item.end} className={styles.link}>
              <Icon name={item.icon} size={22} />
              {item.label}
              {item.unread && <UnreadBadge kind={item.unread} />}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
