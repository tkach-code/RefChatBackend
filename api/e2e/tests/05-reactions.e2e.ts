/* eslint-disable @typescript-eslint/no-explicit-any */
import { expectStatus } from '../lib/client';
import { TestUser, createPost, createUser, eventually } from '../lib/helpers';

// api/endpoints/05-reactions.http: user B reacts to user A's post, changes and removes the reaction.
describe('reactions', () => {
  let a: TestUser;
  let b: TestUser;
  let post: any;
  const noReactions = { like: 0, love: 0, happy: 0, sad: 0, wow: 0, angry: 0 };

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
    post = await createPost(a);
  });

  it('POST /post/reaction adds a reaction', async () => {
    const response = await b.client.post('/post/reaction', {
      postId: post._id,
      type: 'like',
      previousReaction: '',
      postReactions: { ...noReactions, like: 1 },
      profilePicture: b.user.profilePicture
    });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Reaction added successfully');
  });

  it('POST /post/reaction refuses an unknown reaction type', async () => {
    const response = await b.client.post('/post/reaction', { postId: post._id, type: 'meh' });
    expectStatus(response, 400);
  });

  it('GET /post/reactions/:postId lists the reactions', async () => {
    const response = await a.client.get(`/post/reactions/${post._id}`);
    expectStatus(response, 200);
    expect(response.body.count).toBe(1);
    expect(response.body.reactions[0]).toMatchObject({ postId: post._id, type: 'like', username: b.user.username });
  });

  it('GET /post/single/reaction/username/:username/:postId returns one user reaction', async () => {
    const response = await a.client.get(`/post/single/reaction/username/${b.user.username}/${post._id}`);
    expectStatus(response, 200);
    expect(response.body.count).toBe(1);
    expect(response.body.reactions).toMatchObject({ type: 'like', username: b.user.username });
  });

  it('GET /post/reactions/username/:username lists the user reactions (from MongoDB)', async () => {
    await eventually(async () => {
      const response = await a.client.get(`/post/reactions/username/${b.user.username}`);
      expectStatus(response, 200);
      expect(response.body.reactions).toEqual([expect.objectContaining({ postId: post._id, type: 'like' })]);
    });
  });

  it('POST /post/reaction replaces the previous reaction', async () => {
    const response = await b.client.post('/post/reaction', {
      postId: post._id,
      type: 'love',
      previousReaction: 'like',
      postReactions: { ...noReactions, love: 1 },
      profilePicture: b.user.profilePicture
    });
    expectStatus(response, 200);
    const reactions = await a.client.get(`/post/reactions/${post._id}`);
    expect(reactions.body.count).toBe(1);
    expect(reactions.body.reactions[0].type).toBe('love');
  });

  it('DELETE /post/reaction/:postId/:previousReaction/:postReactions removes the reaction', async () => {
    const response = await b.client.delete(`/post/reaction/${post._id}/love/${encodeURIComponent(JSON.stringify(noReactions))}`);
    expectStatus(response, 200);
    expect(response.body.message).toBe('Reaction removed from post');
    const reactions = await a.client.get(`/post/reactions/${post._id}`);
    expect(reactions.body.count).toBe(0);
    await eventually(async () => {
      const byUser = await a.client.get(`/post/reactions/username/${b.user.username}`);
      expect(byUser.body.reactions).toEqual([]);
    });
  });
});
