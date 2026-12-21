import { ApiClient, expectStatus } from '../lib/client';
import { TestUser, createUser, eventually, signIn, waitForEmail } from '../lib/helpers';

// api/endpoints/03-user.http: profiles, user lists, search, profile updates and change password.
describe('user', () => {
  let a: TestUser;
  let b: TestUser;

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
  });

  it('GET /user/profile returns the own profile, email and settings included', async () => {
    const response = await a.client.get('/user/profile');
    expectStatus(response, 200);
    expect(response.body.user).toMatchObject({ _id: a.user._id, uId: a.user.uId, email: a.email });
    expect(response.body.user.notifications).toEqual({ messages: true, reactions: true, comments: true, follows: true });
  });

  it('GET /user/profile/:userId returns the public view of another user', async () => {
    const response = await b.client.get(`/user/profile/${a.user._id}`);
    expectStatus(response, 200);
    expect(response.body.user._id).toBe(a.user._id);
    expect(response.body.user.username).toBe(a.user.username);
    expect(response.body.user.email).toBeUndefined();
    expect(response.body.user.blocked).toBeUndefined();
  });

  it('GET /user/profile/posts/:username/:userId/:uId returns the user and their posts', async () => {
    const response = await b.client.get(`/user/profile/posts/${a.login}/${a.user._id}/${a.user.uId}`);
    expectStatus(response, 200);
    expect(response.body.user._id).toBe(a.user._id);
    expect(response.body.posts).toEqual([]);
  });

  it('GET /user/all/:page lists other users, never the current one', async () => {
    const response = await a.client.get('/user/all/1');
    expectStatus(response, 200);
    expect(Array.isArray(response.body.users)).toBe(true);
    expect(response.body.totalUsers).toBeGreaterThanOrEqual(1);
    expect(response.body.users.map((user: { _id: string }) => user._id)).not.toContain(a.user._id);
    expect(Array.isArray(response.body.followers)).toBe(true);
  });

  it('GET /user/profile/user/suggestions suggests other users', async () => {
    const response = await a.client.get('/user/profile/user/suggestions');
    expectStatus(response, 200);
    expect(Array.isArray(response.body.users)).toBe(true);
    expect(response.body.users.map((user: { _id: string }) => user._id)).not.toContain(a.user._id);
  });

  it('GET /user/profile/search/:query finds users by username, case-insensitively', async () => {
    const response = await b.client.get(`/user/profile/search/${a.login.toUpperCase()}`);
    expectStatus(response, 200);
    expect(response.body.search).toEqual([expect.objectContaining({ _id: a.user._id, username: a.user.username })]);
  });

  it('PUT /user/profile/basic-info updates quote, work, school and location', async () => {
    const info = { quote: 'Testing all the things', work: 'QA Engineer', school: 'Example University', location: 'Kyiv, Ukraine' };
    const response = await a.client.put('/user/profile/basic-info', info);
    expectStatus(response, 200);
    expect(response.body.message).toBe('Updated successfully');
    const profile = await a.client.get('/user/profile');
    expect(profile.body.user).toMatchObject(info);
  });

  it('PUT /user/profile/social-links updates the social links', async () => {
    const social = {
      instagram: 'https://instagram.com/e2e',
      twitter: 'https://twitter.com/e2e',
      facebook: 'https://facebook.com/e2e',
      youtube: 'https://youtube.com/@e2e'
    };
    const response = await a.client.put('/user/profile/social-links', social);
    expectStatus(response, 200);
    const profile = await a.client.get('/user/profile');
    expect(profile.body.user.social).toEqual(social);
  });

  it('PUT /user/profile/settings updates the notification settings', async () => {
    const settings = { messages: false, reactions: true, comments: false, follows: true };
    const response = await a.client.put('/user/profile/settings', settings);
    expectStatus(response, 200);
    expect(response.body.settings).toEqual(settings);
    const profile = await a.client.get('/user/profile');
    expect(profile.body.user.notifications).toEqual(settings);
  });

  it('the profile updates reach MongoDB (a fresh sign-in reads them back)', async () => {
    await eventually(async () => {
      const client = new ApiClient();
      const response = await client.post('/signin', { username: a.login, password: a.password });
      expectStatus(response, 200);
      expect(response.body.user.quote).toBe('Testing all the things');
      expect(response.body.user.social.instagram).toBe('https://instagram.com/e2e');
      expect(response.body.user.notifications.messages).toBe(false);
    });
  });

  it('PUT /user/profile/change-password refuses a wrong current password', async () => {
    const response = await a.client.put('/user/profile/change-password', {
      currentPassword: 'wrong1',
      newPassword: 'qwerty3',
      confirmPassword: 'qwerty3'
    });
    expectStatus(response, 400);
  });

  it('PUT /user/profile/change-password changes the password and emails a confirmation', async () => {
    const response = await a.client.put('/user/profile/change-password', {
      currentPassword: a.password,
      newPassword: 'qwerty3',
      confirmPassword: 'qwerty3'
    });
    expectStatus(response, 200);
    await signIn(a, 'qwerty3');
    expectStatus(await new ApiClient().post('/signin', { username: a.login, password: a.password }), 400);
    await waitForEmail(a.email, 'Password update confirmation');
  });
});
