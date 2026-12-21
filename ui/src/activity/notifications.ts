import type { AppNotification, ReactionType } from '@/api/types';
import { REACTION_NAMES } from '@/notes/reactions';
import { profilePath } from '@/people/peopleKeys';

export const NOTIFICATIONS_KEY = ['notifications'] as const;

const time = (item: AppNotification) => new Date(item.createdAt).getTime() || 0;

/** Newest first. */
export const sortNotifications = (list: AppNotification[]) => [...list].sort((a, b) => time(b) - time(a));

export const unreadNotifications = (list: AppNotification[]) => list.filter((item) => !item.read).length;

export interface NotificationView {
  /** "ana commented on your note" */
  text: string;
  /** The comment, or the note's text, shortened. */
  excerpt: string;
  /** Where opening it leads. */
  to: string;
}

const shorten = (text: string, length = 120) => {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 1).trimEnd()}…` : flat;
};

/** A readable line for a notification, in the notebook's words (design.md, Activity). */
export function describeNotification(item: AppNotification): NotificationView {
  const who = item.userFrom?.username ?? 'Someone';
  switch (item.notificationType) {
    case 'comment':
      return { text: `${who} commented on your note`, excerpt: shorten(item.comment), to: `/notes/${item.entityId}#comments` };
    case 'reactions': {
      const reaction = REACTION_NAMES[item.reaction as ReactionType];
      return {
        text: reaction ? `${who} reacted to your note with ${reaction}` : `${who} reacted to your note`,
        excerpt: shorten(item.post),
        to: `/notes/${item.entityId}`
      };
    }
    case 'follows':
      return { text: `${who} started following you`, excerpt: '', to: profilePath(who) };
    default:
      return { text: item.message || `${who} did something`, excerpt: '', to: '/activity' };
  }
}
