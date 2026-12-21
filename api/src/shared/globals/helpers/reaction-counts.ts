import { IReactions } from '@reaction/interfaces/reaction.interface';

export const REACTION_TYPES: (keyof IReactions)[] = ['like', 'love', 'happy', 'wow', 'sad', 'angry'];

export const isReactionType = (type: unknown): type is keyof IReactions => REACTION_TYPES.includes(type as keyof IReactions);

// The Mongo $inc for one user's reaction changing from `removed` to `added` (either may be missing), with only valid `reactions.<type>` keys.
export function reactionIncrement(removed?: string, added?: string): Record<string, number> {
  const inc: Record<string, number> = {};
  if (isReactionType(removed)) {
    inc[`reactions.${removed}`] = -1;
  }
  if (isReactionType(added)) {
    inc[`reactions.${added}`] = (inc[`reactions.${added}`] ?? 0) + 1;
  }
  return inc;
}
