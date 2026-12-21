/* eslint-disable @typescript-eslint/no-explicit-any */
import { expectStatus } from '../lib/client';
import { TestUser, createPost, createUser, eventually } from '../lib/helpers';

// api/endpoints/09-notification.http: the notifications user A gets when user B comments, reacts and follows.
describe('notifications', () => {
  let a: TestUser;
  let b: TestUser;
  let notification: any;

  const notifications = async (user: TestUser = a): Promise<any[]> => {
    const response = await user.client.get('/notifications');
    expectStatus(response, 200);
    return response.body.notifications;
  };

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
    const post = await createPost(a);
    expectStatus(await b.client.post('/post/comment', { postId: post._id, comment: 'Hi from e2e' }), 200);
    expectStatus(await b.client.post('/post/reaction', { postId: post._id, type: 'like' }), 200);
    expectStatus(await b.client.put(`/user/follow/${a.user._id}`, {}), 200);
  });

  it('GET /notifications lists the notifications of the current user', async () => {
    const list = await eventually(async () => {
      const current = await notifications();
      expect(current.map((item) => item.notificationType).sort()).toEqual(['comment', 'follows', 'reactions']);
      return current;
    });
    expect(list.every((item) => item.userTo === a.user._id && item.read === false)).toBe(true);
    expect(await notifications(b)).toEqual([]);
    notification = list[0];
  });

  it('PUT /notification/:notificationId answers 403 for another user', async () => {
    expectStatus(await b.client.put(`/notification/${notification._id}`, {}), 403);
  });

  it('PUT /notification/:notificationId marks the notification as read', async () => {
    const response = await a.client.put(`/notification/${notification._id}`, {});
    expectStatus(response, 200);
    expect(response.body.message).toBe('Notification marked as read');
    await eventually(async () => {
      expect((await notifications()).find((item) => item._id === notification._id)?.read).toBe(true);
    });
  });

  it('DELETE /notification/:notificationId deletes the notification', async () => {
    const response = await a.client.delete(`/notification/${notification._id}`);
    expectStatus(response, 200);
    expect(response.body.message).toBe('Notification deleted successfully');
    await eventually(async () => {
      const ids = (await notifications()).map((item) => item._id);
      expect(ids).not.toContain(notification._id);
      expect(ids).toHaveLength(2);
    });
  });

  it('DELETE /notification/:notificationId answers 404 for a notification that does not exist', async () => {
    expectStatus(await a.client.delete('/notification/0123456789abcdef01234567'), 404);
  });
});
