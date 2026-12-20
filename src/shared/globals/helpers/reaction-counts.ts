import { IReactions } from '@reaction/interfaces/reaction.interface';

export const REACTION_TYPES: (keyof IReactions)[] = ['like', 'love', 'happy', 'wow', 'sad', 'angry'];

export const isReactionType = (type: unknown): type is keyof IReactions => REACTION_TYPES.includes(type as keyof IReactions);

const emptyCounts = (): IReactions => ({ like: 0, love: 0, happy: 0, wow: 0, sad: 0, angry: 0 });

// The counters after one user's reaction changes from `removed` to `added` (either may be missing).
// Unknown types are ignored and counts never go below zero.
export function applyReactionChange(counts: Partial<IReactions> | null | undefined, removed?: string, added?: string): IReactions {
  const next: IReactions = { ...emptyCounts(), ...(counts ?? {}) };
  if (isReactionType(removed)) {
    next[removed] = Math.max((Number(next[removed]) || 0) - 1, 0);
  }
  if (isReactionType(added)) {
    next[added] = (Number(next[added]) || 0) + 1;
  }
  return next;
}

// The Mongo $inc for the same change, with only valid `reactions.<type>` keys.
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
