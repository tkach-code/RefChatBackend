/* eslint-disable @typescript-eslint/no-explicit-any */
import { ApiClient, ApiResponse, expectStatus } from '../lib/client';
import { GATEWAY_API_RATE_LIMIT, GATEWAY_URL } from '../lib/config';
import { PASSWORD, PNG_DATA_URL, eventually, uniqueUsername } from '../lib/helpers';

// One happy flow through the Kong gateway (gateway/kong.yml): two users sign up and in, each writes a
// post, comments on and reacts to the other's post. 19 requests, 4 of them on the auth route, which
// Kong limits to 10 a minute and 60 an hour per IP: run it at most twice a minute.
describe('happy flow through the gateway', () => {
  const client = (name: string): ApiClient => new ApiClient(name, { baseUrl: GATEWAY_URL, record: false });
  const users = [uniqueUsername(), uniqueUsername()].map((login) => ({ login, client: client(login), user: {} as any, post: {} as any }));
  const [a, b] = users;

  /** The response came through Kong: its rate-limiting plugin adds headers the API never sends. */
  const expectGateway = (response: ApiResponse, limitPerMinute: number): void => {
    expect(response.headers.get('x-ratelimit-limit-minute')).toBe(`${limitPerMinute}`);
    expect(response.headers.get('x-request-id')).toBeTruthy();
  };
  const AUTH_LIMIT = 10;
  const API_LIMIT = GATEWAY_API_RATE_LIMIT;

  it('GET /health reaches the API through the gateway', async () => {
    const response = await client('anonymous').get('/health', { root: true });
    expectStatus(response, 200);
    expectGateway(response, API_LIMIT);
    expect(response.text).toContain('Server instance is healthy');
  });

  it('two users sign up', async () => {
    for (const { login } of users) {
      const response = await client(login).post('/signup', {
        username: login,
        password: PASSWORD,
        email: `${login}@example.com`,
        avatarColor: '#2196f3',
        avatarImage: PNG_DATA_URL
      });
      expectStatus(response, 201);
      expectGateway(response, AUTH_LIMIT);
    }
  });

  it('both sign in', async () => {
    for (const user of users) {
      const response = await user.client.post('/signin', { username: user.login, password: PASSWORD });
      expectStatus(response, 200);
      expectGateway(response, AUTH_LIMIT);
      expect(user.client.hasSession()).toBe(true);
      user.user = response.body.user;
    }
  });

  it('the profile picture is served by the gateway (/media)', async () => {
    const { pathname } = new URL(a.user.profilePicture);
    expect(pathname).toMatch(/^\/media\/t\/profile\/.+\.png$/);
    const response = await a.client.get(pathname, { root: true });
    expectStatus(response, 200);
    expect(response.headers.get('content-type')).toContain('image/');
  });

  it('each user creates a post', async () => {
    for (const user of users) {
      const text = `Gateway post by ${user.login}`;
      const response = await user.client.post('/post', {
        post: text,
        bgColor: '#4caf50',
        privacy: 'Public',
        gifUrl: '',
        profilePicture: user.user.profilePicture,
        feelings: 'happy'
      });
      expectStatus(response, 201);
      expectGateway(response, API_LIMIT);
      user.post = await eventually(async () => {
        const posts = await user.client.get(`/user/profile/posts/${user.login}/${user.user._id}/${user.user.uId}`);
        expectStatus(posts, 200);
        const post = posts.body.posts.find((candidate: any) => candidate.post === text);
        expect(post).toBeDefined();
        return post;
      });
    }
  });

  it("each user comments on the other's post", async () => {
    for (const [user, other] of [
      [a, b],
      [b, a]
    ]) {
      const response = await user.client.post('/post/comment', {
        postId: other.post._id,
        comment: `Nice post, ${other.user.username}!`,
        profilePicture: user.user.profilePicture
      });
      expectStatus(response, 200);
      expectGateway(response, API_LIMIT);
    }
  });

  it("each user reacts to the other's post", async () => {
    for (const [user, other, type] of [
      [a, b, 'love'],
      [b, a, 'like']
    ] as const) {
      const response = await user.client.post('/post/reaction', {
        postId: other.post._id,
        type,
        profilePicture: user.user.profilePicture
      });
      expectStatus(response, 200);
      expectGateway(response, API_LIMIT);
    }
  });

  it('each post shows the comment and the reaction of the other user', async () => {
    for (const [owner, other, type] of [
      [a, b, 'like'],
      [b, a, 'love']
    ] as const) {
      const comments = await owner.client.get(`/post/comments/${owner.post._id}`);
      expectStatus(comments, 200);
      expect(comments.body.comments).toEqual([
        expect.objectContaining({ username: other.user.username, comment: `Nice post, ${owner.user.username}!` })
      ]);

      const reactions = await owner.client.get(`/post/reactions/${owner.post._id}`);
      expectStatus(reactions, 200);
      expect(reactions.body.count).toBe(1);
      expect(reactions.body.reactions[0]).toMatchObject({ username: other.user.username, type });
    }
  });

  it('the feed shows both posts', async () => {
    const response = await a.client.get('/post/all/1');
    expectStatus(response, 200);
    expectGateway(response, API_LIMIT);
    const ids = response.body.posts.map((post: any) => post._id);
    expect(ids).toEqual(expect.arrayContaining([a.post._id, b.post._id]));
  });
});
