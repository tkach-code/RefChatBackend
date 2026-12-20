import { reactionIncrement } from '@global/helpers/reaction-counts';

describe('reaction counts', () => {
  it('should build a Mongo $inc with valid keys only', () => {
    expect(reactionIncrement('like', 'love')).toEqual({ 'reactions.like': -1, 'reactions.love': 1 });
    expect(reactionIncrement(undefined, 'wow')).toEqual({ 'reactions.wow': 1 });
    expect(reactionIncrement('', 'bogus')).toEqual({});
  });
});
