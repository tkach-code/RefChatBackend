import { applyReactionChange, reactionIncrement } from '@global/helpers/reaction-counts';

describe('reaction counts', () => {
  it('should move one count from the old reaction to the new one', () => {
    expect(applyReactionChange({ like: 2, love: 0 }, 'like', 'love')).toEqual({ like: 1, love: 1, happy: 0, wow: 0, sad: 0, angry: 0 });
  });

  it('should ignore missing and unknown reaction types', () => {
    expect(applyReactionChange(null, '', 'like')).toEqual({ like: 1, love: 0, happy: 0, wow: 0, sad: 0, angry: 0 });
    expect(applyReactionChange({ like: 1 }, 'undefined', 'bogus')).toMatchObject({ like: 1 });
  });

  it('should never go below zero', () => {
    expect(applyReactionChange({ like: 0 }, 'like')).toMatchObject({ like: 0 });
  });

  it('should build a Mongo $inc with valid keys only', () => {
    expect(reactionIncrement('like', 'love')).toEqual({ 'reactions.like': -1, 'reactions.love': 1 });
    expect(reactionIncrement(undefined, 'wow')).toEqual({ 'reactions.wow': 1 });
    expect(reactionIncrement('', 'bogus')).toEqual({});
  });
});
