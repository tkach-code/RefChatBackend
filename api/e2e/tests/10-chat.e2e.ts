/* eslint-disable @typescript-eslint/no-explicit-any */
import { expectStatus } from '../lib/client';
import { PNG_DATA_URL, TestUser, createUser, waitForEmail } from '../lib/helpers';

// api/endpoints/10-chat.http: user B chats with user A.
describe('chat', () => {
  let a: TestUser;
  let b: TestUser;
  let c: TestUser;
  let conversationId = '';
  let messageId = '';

  beforeAll(async () => {
    a = await createUser();
    b = await createUser();
    c = await createUser();
  });

  const message = (fields: Record<string, unknown>): Record<string, unknown> => ({
    conversationId,
    receiverId: a.user._id,
    receiverUsername: a.user.username,
    receiverAvatarColor: a.user.avatarColor,
    receiverProfilePicture: a.user.profilePicture,
    body: '',
    gifUrl: '',
    isRead: false,
    selectedImage: '',
    ...fields
  });
  const messages = async (user: TestUser, otherUser: TestUser): Promise<any[]> => {
    const response = await user.client.get(`/chat/message/user/${otherUser.user._id}`);
    expectStatus(response, 200);
    return response.body.messages;
  };

  it('POST /chat/message/add-chat-users opens a chat between two users', async () => {
    const response = await b.client.post('/chat/message/add-chat-users', { userOne: b.user.username, userTwo: a.user.username });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Users added');
  });

  it('POST /chat/message/add-chat-users refuses a pair without the current user', async () => {
    const response = await b.client.post('/chat/message/add-chat-users', { userOne: a.user.username, userTwo: c.user.username });
    expectStatus(response, 400);
  });

  it('POST /chat/message sends the first message and starts a conversation', async () => {
    const response = await b.client.post('/chat/message', message({ body: 'Hi! This is e2e.' }));
    expectStatus(response, 200);
    expect(response.body.message).toBe('Message added');
    conversationId = response.body.conversationId;
    expect(conversationId).toMatch(/^[0-9a-f]{24}$/);
  });

  it('POST /chat/message sends a message with an image in the same conversation', async () => {
    const response = await b.client.post('/chat/message', message({ body: 'And here is a picture.', selectedImage: PNG_DATA_URL }));
    expectStatus(response, 200);
    expect(response.body.conversationId).toBe(conversationId);
  });

  it('POST /chat/message emails the receiver about unread messages (Mailpit)', async () => {
    await waitForEmail(a.email, `You've received messages from ${b.user.username}`);
  });

  it('POST /chat/message refuses a body without a receiver', async () => {
    expectStatus(await b.client.post('/chat/message', { body: 'to nobody' }), 400);
  });

  it('GET /chat/message/conversation-list returns the last message per conversation', async () => {
    const response = await b.client.get('/chat/message/conversation-list');
    expectStatus(response, 200);
    expect(response.body.list).toEqual([expect.objectContaining({ conversationId, body: 'And here is a picture.' })]);
  });

  it('GET /chat/message/user/:receiverId returns the messages, oldest first', async () => {
    const list = await messages(b, a);
    expect(list.map((item) => item.body)).toEqual(['Hi! This is e2e.', 'And here is a picture.']);
    expect(list[1].selectedImage).toMatch(/\/t\/chat\/.+\.png$/);
    messageId = list[1]._id;
  });

  it('PUT /chat/message/reaction adds a reaction to a message', async () => {
    const response = await a.client.put('/chat/message/reaction', { conversationId, messageId, reaction: 'love', type: 'add' });
    expectStatus(response, 200);
    const reacted = (await messages(b, a)).find((item) => item._id === messageId);
    expect(reacted.reaction).toEqual([expect.objectContaining({ type: 'love', senderName: a.user.username })]);
  });

  it('PUT /chat/message/reaction answers 403 for a user outside the conversation', async () => {
    expectStatus(await c.client.put('/chat/message/reaction', { conversationId, messageId, reaction: 'love', type: 'add' }), 403);
  });

  it('PUT /chat/message/reaction removes the reaction', async () => {
    const response = await a.client.put('/chat/message/reaction', { conversationId, messageId, reaction: 'love', type: 'remove' });
    expectStatus(response, 200);
    const reacted = (await messages(b, a)).find((item) => item._id === messageId);
    expect(reacted.reaction).toEqual([]);
  });

  it('PUT /chat/message/mark-as-read marks the messages from the sender to the receiver as read', async () => {
    // A's own reply, sent before A reads B's messages, stays unread: only B's messages to A are marked.
    const reply = await a.client.post('/chat/message', {
      ...message({ body: 'A reply from A.' }),
      receiverId: b.user._id,
      receiverUsername: b.user.username,
      receiverAvatarColor: b.user.avatarColor,
      receiverProfilePicture: b.user.profilePicture
    });
    expectStatus(reply, 200);
    const response = await a.client.put('/chat/message/mark-as-read', { senderId: b.user._id, receiverId: a.user._id });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Message marked as read');
    const list = await messages(a, b);
    expect(list.filter((item) => item.senderId === b.user._id).every((item) => item.isRead === true)).toBe(true);
    expect(list.find((item) => item.body === 'A reply from A.').isRead).toBe(false);
  });

  it('DELETE /chat/message/mark-as-deleted/... answers 403 for deleting for everyone a message of someone else', async () => {
    const response = await a.client.delete(`/chat/message/mark-as-deleted/${messageId}/${b.user._id}/${a.user._id}/deleteForEveryone`);
    expectStatus(response, 403);
  });

  it('DELETE /chat/message/mark-as-deleted/:messageId/:senderId/:receiverId/:type deletes a message for me', async () => {
    const response = await a.client.delete(`/chat/message/mark-as-deleted/${messageId}/${b.user._id}/${a.user._id}/deleteForMe`);
    expectStatus(response, 200);
    expect(response.body.message).toBe('Message marked as deleted');
    expect((await messages(a, b)).find((item) => item._id === messageId)?.deleteForMe).toBe(true);
  });

  it('POST /chat/message/remove-chat-users closes the chat', async () => {
    const response = await b.client.post('/chat/message/remove-chat-users', { userOne: b.user.username, userTwo: a.user.username });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Users removed');
  });

  it('chat across a block answers 403', async () => {
    expectStatus(await c.client.put(`/user/block/${a.user._id}`, {}), 200);
    expectStatus(await c.client.get(`/chat/message/user/${a.user._id}`), 403);
    expectStatus(
      await c.client.post('/chat/message', {
        receiverId: a.user._id,
        receiverUsername: a.user.username,
        receiverAvatarColor: a.user.avatarColor,
        receiverProfilePicture: a.user.profilePicture,
        body: 'blocked'
      }),
      403
    );
  });
});
