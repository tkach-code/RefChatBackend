import { REACTION_TYPES, type Post, type ReactionType } from '@/api/types';

/** All reactions on a post, of every type. */
export const reactionTotal = (post: Pick<Post, 'reactions'>): number =>
  REACTION_TYPES.reduce((sum, type) => sum + (Number(post.reactions?.[type]) || 0), 0);

export const REACTION_NAMES: Record<ReactionType, string> = {
  like: 'Like',
  love: 'Love',
  happy: 'Happy',
  wow: 'Wow',
  sad: 'Sad',
  angry: 'Angry'
};
