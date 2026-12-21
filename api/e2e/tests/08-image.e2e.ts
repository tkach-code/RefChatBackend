/* eslint-disable @typescript-eslint/no-explicit-any */
import { expectStatus } from '../lib/client';
import { PNG_DATA_URL, TestUser, createUser, eventually } from '../lib/helpers';

// api/endpoints/08-image.http: profile and background images, the image list, deleting images.
describe('images', () => {
  let a: TestUser;
  let b: TestUser;

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
  });

  const profile = async (): Promise<any> => (await a.client.get('/user/profile')).body.user;
  const images = async (viewer: TestUser = a): Promise<any[]> => {
    const response = await viewer.client.get(`/images/${a.user._id}`);
    expectStatus(response, 200);
    return response.body.images;
  };

  it('GET /images/:userId lists the images of a user (none yet: the signup avatar is not listed)', async () => {
    expect(await images()).toEqual([]);
  });

  it('POST /images/profile uploads a new profile picture', async () => {
    const response = await a.client.post('/images/profile', { image: PNG_DATA_URL });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Image added successfully');
    const user = await profile();
    expect(user.profilePicture).toMatch(/\/t\/profile\/.+\.png$/);
    expect(user.profilePicture).not.toBe(a.user.profilePicture);
  });

  it('POST /images/profile refuses something that is not an image data URL', async () => {
    expectStatus(await a.client.post('/images/profile', { image: 'data:text/plain;base64,aGVsbG8=' }), 400);
  });

  it('POST /images/background uploads a background image', async () => {
    const response = await a.client.post('/images/background', { image: PNG_DATA_URL });
    expectStatus(response, 200);
    const user = await profile();
    expect(user.bgImageId).toMatch(/^background\/.+\.png$/);
    expect(user.bgImageVersion).toBeTruthy();
  });

  it('POST /images/background takes an existing Openinary URL without uploading', async () => {
    const existing = (await profile()).profilePicture;
    const response = await a.client.post('/images/background', { image: existing });
    expectStatus(response, 200);
    expect((await profile()).bgImageId).toMatch(/^profile\/.+\.png$/);
  });

  it('POST /images/background refuses a URL that is not Openinary media', async () => {
    expectStatus(await a.client.post('/images/background', { image: 'https://example.com/picture.png' }), 400);
  });

  it('DELETE /images/background/:bgImageId deletes the background image', async () => {
    const { bgImageId } = await profile();
    // The image record is saved by a queue job, and the delete looks it up in MongoDB.
    await eventually(async () => {
      expectStatus(await a.client.delete(`/images/background/${encodeURIComponent(bgImageId)}`), 200);
    });
    const user = await profile();
    expect(user.bgImageId).toBe('');
    expect(user.bgImageVersion).toBe('');
  });

  it('DELETE /images/:imageId answers 403 for another user', async () => {
    const list = await eventually(async () => {
      const current = await images();
      expect(current.length).toBeGreaterThan(0);
      return current;
    });
    expectStatus(await b.client.delete(`/images/${list[list.length - 1]._id}`), 403);
  });

  it('DELETE /images/:imageId deletes an image', async () => {
    const list = await images();
    const imageId = list[list.length - 1]._id;
    const response = await a.client.delete(`/images/${imageId}`);
    expectStatus(response, 200);
    expect(response.body.message).toBe('Image deleted successfully');
    await eventually(async () => {
      expect((await images()).map((image) => image._id)).not.toContain(imageId);
    });
  });
});
