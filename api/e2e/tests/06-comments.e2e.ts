/* eslint-disable @typescript-eslint/no-explicit-any */
import { expectStatus } from '../lib/client';
import { TestUser, createPost, createUser } from '../lib/helpers';

// api/endpoints/06-comments.http: user B comments on user A's post.
describe('comments', () => {
  let a: TestUser;
  let b: TestUser;
  let post: any;
  let commentId = '';
  const text = 'Nice post! Greetings from e2e.';

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
    post = await createPost(a);
  });

  it('POST /post/comment adds a comment', async () => {
    const response = await b.client.post('/post/comment', { postId: post._id, comment: text, profilePicture: b.user.profilePicture });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Comment created successfully');
  });

  it('POST /post/comment refuses an empty comment', async () => {
    expectStatus(await b.client.post('/post/comment', { postId: post._id, comment: '' }), 400);
  });

  it('POST /post/comment answers 404 for a post that does not exist', async () => {
    expectStatus(await b.client.post('/post/comment', { postId: '0123456789abcdef01234567', comment: text }), 404);
  });

  it('GET /post/comments/:postId lists the comments, newest first', async () => {
    const response = await a.client.get(`/post/comments/${post._id}`);
    expectStatus(response, 200);
    expect(response.body.comments).toEqual([expect.objectContaining({ postId: post._id, comment: text, username: b.user.username })]);
    commentId = response.body.comments[0]._id;
  });

  it('GET /post/commentsnames/:postId counts the comments and names the commenters', async () => {
    const response = await a.client.get(`/post/commentsnames/${post._id}`);
    expectStatus(response, 200);
    expect(response.body.comments).toEqual({ count: 1, names: [b.user.username] });
  });

  it('GET /post/single/comment/:postId/:commentId returns one comment', async () => {
    const response = await a.client.get(`/post/single/comment/${post._id}/${commentId}`);
    expectStatus(response, 200);
    expect(response.body.comments).toMatchObject({ _id: commentId, comment: text });
  });
});
