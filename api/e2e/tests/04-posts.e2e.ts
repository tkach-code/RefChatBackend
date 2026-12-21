/* eslint-disable @typescript-eslint/no-explicit-any */
import { expectStatus } from '../lib/client';
import { MP4_DATA_URL, PNG_DATA_URL, TestUser, createPost, createUser, eventually, userPosts } from '../lib/helpers';

// api/endpoints/04-posts.http: create, update and delete text, image and video posts; the feeds.
describe('posts', () => {
  let a: TestUser;
  let b: TestUser;
  let textPost: any;
  let imagePost: any;
  let videoPost: any;

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
  });

  const findPost = async (owner: TestUser, postId: string, viewer: TestUser = owner): Promise<any> => {
    const post = (await userPosts(viewer, owner)).find((candidate) => candidate._id === postId);
    if (!post) {
      throw new Error(`Post ${postId} not found`);
    }
    return post;
  };

  it('POST /post creates a text post', async () => {
    textPost = await createPost(a, { post: 'Hello from e2e', feelings: 'happy', privacy: 'Public' });
    expect(textPost).toMatchObject({ post: 'Hello from e2e', feelings: 'happy', privacy: 'Public', userId: a.user._id });
  });

  it('PUT /post/:postId updates the text post', async () => {
    const response = await a.client.put(`/post/${textPost._id}`, {
      post: 'Hello from e2e (edited)',
      bgColor: '#4caf50',
      privacy: 'Followers',
      gifUrl: '',
      profilePicture: a.user.profilePicture,
      feelings: 'love',
      imgId: '',
      imgVersion: ''
    });
    expectStatus(response, 200);
    await eventually(async () => {
      expect(await findPost(a, textPost._id)).toMatchObject({ post: 'Hello from e2e (edited)', feelings: 'love', privacy: 'Followers' });
    });
  });

  it('PUT /post/:postId answers 403 for another user', async () => {
    const response = await b.client.put(`/post/${textPost._id}`, { post: 'not mine' });
    expectStatus(response, 403);
  });

  it('POST /post/image/post creates a post with an uploaded image', async () => {
    const response = await a.client.post('/post/image/post', {
      post: 'A post with a picture',
      bgColor: '',
      privacy: 'Public',
      gifUrl: '',
      profilePicture: a.user.profilePicture,
      feelings: 'wow',
      image: PNG_DATA_URL
    });
    expectStatus(response, 201);
    imagePost = await eventually(async () => {
      const post = (await userPosts(a)).find((candidate) => candidate.post === 'A post with a picture');
      expect(post?.imgId).toMatch(/^posts\/.+\.png$/);
      expect(post?.imgVersion).toBeTruthy();
      return post;
    });
  });

  it('POST /post/image/post refuses a body without an image', async () => {
    const response = await a.client.post('/post/image/post', { post: 'no image', privacy: 'Public' });
    expectStatus(response, 400);
  });

  it('PUT /post/image/:postId keeps the image when imgId and imgVersion are sent back', async () => {
    const response = await a.client.put(`/post/image/${imagePost._id}`, {
      post: 'A post with a picture (same image)',
      bgColor: '',
      privacy: 'Public',
      gifUrl: '',
      profilePicture: a.user.profilePicture,
      feelings: 'wow',
      imgId: imagePost.imgId,
      imgVersion: imagePost.imgVersion,
      image: PNG_DATA_URL
    });
    expectStatus(response, 200);
    await eventually(async () => {
      expect(await findPost(a, imagePost._id)).toMatchObject({ post: 'A post with a picture (same image)', imgId: imagePost.imgId });
    });
  });

  it('PUT /post/image/:postId uploads a new image without imgId and imgVersion', async () => {
    const response = await a.client.put(`/post/image/${imagePost._id}`, {
      post: 'A post with a picture (new image)',
      bgColor: '',
      privacy: 'Public',
      gifUrl: '',
      profilePicture: a.user.profilePicture,
      feelings: 'happy',
      image: PNG_DATA_URL
    });
    expectStatus(response, 200);
    await eventually(async () => {
      const post = await findPost(a, imagePost._id);
      expect(post.post).toBe('A post with a picture (new image)');
      expect(post.imgId).toMatch(/^posts\/.+\.png$/);
      expect(post.imgId).not.toBe(imagePost.imgId);
    });
  });

  it('POST /post/video/post creates a post with an uploaded video', async () => {
    const response = await a.client.post('/post/video/post', {
      post: 'A post with a video',
      bgColor: '',
      privacy: 'Public',
      gifUrl: '',
      profilePicture: a.user.profilePicture,
      feelings: 'happy',
      video: MP4_DATA_URL
    });
    expectStatus(response, 201);
    videoPost = await eventually(async () => {
      const post = (await userPosts(a)).find((candidate) => candidate.post === 'A post with a video');
      expect(post?.videoId).toMatch(/^posts\/.+\.mp4$/);
      expect(post?.videoVersion).toBeTruthy();
      return post;
    });
  });

  it('PUT /post/video/:postId uploads a new video', async () => {
    const response = await a.client.put(`/post/video/${videoPost._id}`, {
      post: 'A post with a video (new video)',
      bgColor: '',
      privacy: 'Public',
      gifUrl: '',
      profilePicture: a.user.profilePicture,
      feelings: 'love',
      video: MP4_DATA_URL
    });
    expectStatus(response, 200);
    await eventually(async () => {
      const post = await findPost(a, videoPost._id);
      expect(post.post).toBe('A post with a video (new video)');
      expect(post.videoId).toMatch(/^posts\/.+\.mp4$/);
      expect(post.videoId).not.toBe(videoPost.videoId);
    });
  });

  it('GET /post/all/:page shows public posts to others, not Private ones', async () => {
    const privatePost = await createPost(a, { post: 'A private post', privacy: 'Private' });
    const response = await b.client.get('/post/all/1');
    expectStatus(response, 200);
    expect(response.body.totalPosts).toBeGreaterThanOrEqual(1);
    const ids = response.body.posts.map((post: { _id: string }) => post._id);
    expect(ids).toContain(videoPost._id);
    expect(ids).not.toContain(privatePost._id);
    expect(ids).not.toContain(textPost._id); // Followers only, and b does not follow a
  });

  it('GET /post/images/:page lists posts with images', async () => {
    const response = await b.client.get('/post/images/1');
    expectStatus(response, 200);
    expect(response.body.posts.map((post: { _id: string }) => post._id)).toContain(imagePost._id);
    expect(response.body.posts.every((post: { imgId?: string; gifUrl?: string }) => post.imgId || post.gifUrl)).toBe(true);
  });

  it('GET /post/videos/:page lists posts with videos', async () => {
    const response = await b.client.get('/post/videos/1');
    expectStatus(response, 200);
    expect(response.body.posts.map((post: { _id: string }) => post._id)).toContain(videoPost._id);
    expect(response.body.posts.every((post: { videoId?: string }) => post.videoId)).toBe(true);
  });

  it('GET /post/:postId sends a post the user may see', async () => {
    const response = await b.client.get(`/post/${videoPost._id}`);
    expectStatus(response, 200);
    expect(response.body.post).toMatchObject({ _id: videoPost._id, userId: a.user._id, post: 'A post with a video (new video)', privacy: 'Public' });
    expect(response.body.post.reactions).toBeDefined();
  });

  it('GET /post/:postId answers 404 for a post hidden from the user, and for one that does not exist', async () => {
    expectStatus(await b.client.get(`/post/${textPost._id}`), 404); // Followers only, and b does not follow a
    expectStatus(await a.client.get(`/post/${textPost._id}`), 200);
    expectStatus(await a.client.get('/post/0123456789abcdef01234567'), 404);
  });

  it('DELETE /post/:postId answers 403 for another user', async () => {
    expectStatus(await b.client.delete(`/post/${textPost._id}`), 403);
  });

  it('DELETE /post/:postId deletes the post', async () => {
    const post = await createPost(a, { post: 'This post will be deleted', privacy: 'Private' });
    const response = await a.client.delete(`/post/${post._id}`);
    expectStatus(response, 200);
    expect(response.body.message).toBe('Post deleted successfully');
    await eventually(async () => {
      expect((await userPosts(a)).map((candidate) => candidate._id)).not.toContain(post._id);
    });
  });

  it('DELETE /post/:postId answers 404 for a post that does not exist', async () => {
    expectStatus(await a.client.delete('/post/0123456789abcdef01234567'), 404);
  });
});
