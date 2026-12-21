import { expectStatus } from '../lib/client';
import { TestUser, createUser, eventually } from '../lib/helpers';

// api/endpoints/07-follower.http: user B follows, unfollows, blocks and unblocks user A.
describe('followers and blocking', () => {
  let a: TestUser;
  let b: TestUser;
  const ids = (users: { _id: string }[]): string[] => users.map((user) => `${user._id}`);

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
  });

  it('PUT /user/follow/:followerId follows the user', async () => {
    const response = await b.client.put(`/user/follow/${a.user._id}`, {});
    expectStatus(response, 200);
    expect(response.body.message).toBe('Following user now');
  });

  it('PUT /user/follow/:followerId refuses to follow twice, or yourself', async () => {
    expectStatus(await b.client.put(`/user/follow/${a.user._id}`, {}), 400);
    expectStatus(await b.client.put(`/user/follow/${b.user._id}`, {}), 400);
  });

  it('GET /user/following lists the users B follows', async () => {
    const response = await b.client.get('/user/following');
    expectStatus(response, 200);
    expect(ids(response.body.following)).toEqual([a.user._id]);
  });

  it('GET /user/followers/:userId lists the followers of A', async () => {
    const response = await b.client.get(`/user/followers/${a.user._id}`);
    expectStatus(response, 200);
    expect(ids(response.body.followers)).toEqual([b.user._id]);
    const profile = await a.client.get('/user/profile');
    expect(profile.body.user.followersCount).toBe(1);
  });

  it('PUT /user/unfollow/:followeeId/:followerId unfollows the user', async () => {
    // The follow is saved by a queue job: let it finish, so that the unfollow is not overtaken by it.
    await eventually(async () => {
      const followers = await a.client.get(`/user/followers/${a.user._id}`);
      expect(ids(followers.body.followers)).toEqual([b.user._id]);
    });
    const response = await b.client.put(`/user/unfollow/${a.user._id}/${b.user._id}`, {});
    expectStatus(response, 200);
    expect(response.body.message).toBe('Unfollowed user now');
    const following = await b.client.get('/user/following');
    expect(following.body.following).toEqual([]);
  });

  it('PUT /user/block/:followerId blocks the user, who can no longer see the profile', async () => {
    const response = await b.client.put(`/user/block/${a.user._id}`, {});
    expectStatus(response, 200);
    expect(response.body.message).toBe('User blocked');
    const profile = await b.client.get('/user/profile');
    expect(profile.body.user.blocked).toEqual([a.user._id]);
    expectStatus(await a.client.get(`/user/profile/${b.user._id}`), 404);
    expectStatus(await a.client.put(`/user/follow/${b.user._id}`, {}), 404);
  });

  it('GET /user/blocked lists the people the current user blocked, and not who blocked them', async () => {
    const response = await b.client.get('/user/blocked');
    expectStatus(response, 200);
    expect(response.body.users).toEqual([expect.objectContaining({ _id: a.user._id, username: a.user.username })]);
    expect(response.body.users[0].email).toBeUndefined();
    const theirs = await a.client.get('/user/blocked');
    expectStatus(theirs, 200);
    expect(theirs.body.users).toEqual([]);
  });

  it('PUT /user/block/:followerId refuses to block yourself', async () => {
    expectStatus(await b.client.put(`/user/block/${b.user._id}`, {}), 400);
  });

  it('PUT /user/unblock/:followerId unblocks the user', async () => {
    const response = await b.client.put(`/user/unblock/${a.user._id}`, {});
    expectStatus(response, 200);
    expect(response.body.message).toBe('User unblocked');
    const profile = await b.client.get('/user/profile');
    expect(profile.body.user.blocked).toEqual([]);
    expectStatus(await a.client.get(`/user/profile/${b.user._id}`), 200);
    expect((await b.client.get('/user/blocked')).body.users).toEqual([]);
  });
});
