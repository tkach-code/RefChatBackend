import type { IconName } from '@/components/Icon';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Active only on this exact path (Home), not on paths under it. */
  end?: boolean;
  /** Shows a count of unread items. */
  unread?: 'chat' | 'activity';
}

/** The notebook index (desktop and tablet). */
export function indexItems(username: string): NavItem[] {
  return [
    { to: '/', label: 'Home', icon: 'home', end: true },
    { to: '/photos', label: 'Photos', icon: 'image' },
    { to: '/videos', label: 'Videos', icon: 'video' },
    { to: '/people', label: 'People', icon: 'people' },
    { to: '/chat', label: 'Chat', icon: 'chat', unread: 'chat' },
    { to: '/activity', label: 'Activity', icon: 'activity', unread: 'activity' },
    { to: `/people/${encodeURIComponent(username)}`, label: 'Profile', icon: 'profile' }
  ];
}

/** The bottom navigation on phones; Profile and Settings are in the account menu. */
export const bottomItems: NavItem[] = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/search', label: 'Search', icon: 'search' },
  { to: '/notes/new', label: 'Write', icon: 'write' },
  { to: '/chat', label: 'Chat', icon: 'chat', unread: 'chat' },
  { to: '/activity', label: 'Activity', icon: 'activity', unread: 'activity' }
];
