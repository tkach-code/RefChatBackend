import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@/api/types';
import { routes } from '@/routes';
import { myMessage, testMessage } from '@/test/chat';
import { fakeApi, sentBody, type FakeReply } from '@/test/fetch';
import { testPerson } from '@/test/people';
import { renderRoutes, testUser } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const ana = testPerson();
const ID = ana._id;
const ME = testUser._id;

function openChat(messages: ChatMessage[], replies: Record<string, FakeReply | FakeReply[]> = {}, path = '/chat/Ana') {
  const fetchMock = fakeApi({
    'GET /chat/message/conversation-list': { body: { list: messages.length ? [messages[messages.length - 1]] : [] } },
    'GET /user/profile/search/Ana': { body: { search: [{ _id: ID, username: 'Ana', avatarColor: '', profilePicture: '' }] } },
    [`GET /user/profile/${ID}`]: { body: { user: { ...ana, profilePicture: 'https://media.example/ana.png' } } },
    [`GET /chat/message/user/${ID}`]: { body: { messages } },
    'POST /chat/message/add-chat-users': { body: {} },
    'POST /chat/message/remove-chat-users': { body: {} },
    'PUT /chat/message/mark-as-read': { body: {} },
    ...replies
  });
  return { ...renderRoutes(routes, { path }), fetchMock };
}

const log = () => screen.findByRole('log', { name: 'Messages with Ana' });

describe('chat', () => {
  it('lists conversations with the unread ones marked, and counts them on the Chat link', async () => {
    fakeApi({
      'GET /chat/message/conversation-list': {
        body: {
          list: [
            myMessage({ conversationId: 'c2', receiverUsername: 'Bo', receiverId: 'b0', createdAt: '2026-12-20T10:00:00Z' }),
            testMessage({ createdAt: '2026-12-21T10:00:00Z' })
          ]
        }
      }
    });
    renderRoutes(routes, { path: '/chat' });
    const list = await screen.findByRole('navigation', { name: 'Conversations' });
    const links = within(list).getAllByRole('link');
    expect(links[0]).toHaveAccessibleName(/^Ana, Hello Mira, .+,\s?unread$/);
    expect(links[0]).toHaveAttribute('href', '/chat/Ana');
    expect(links[1]).toHaveAccessibleName(/^Bo, You: Hi Ana, /);
    expect(screen.getAllByRole('link', { name: 'Chat (1 unread)' }).length).toBeGreaterThan(0);
    expect(screen.getByText('Choose a conversation')).toBeInTheDocument();
  });

  it('says when there are no conversations yet', async () => {
    fakeApi({ 'GET /chat/message/conversation-list': { body: { list: [] } } });
    renderRoutes(routes, { path: '/chat' });
    expect(await screen.findByText('No conversations yet.')).toBeInTheDocument();
  });

  it('opens a conversation: registers it as open, marks it read, and shows what was read', async () => {
    const { fetchMock } = openChat([myMessage({ isRead: true }), testMessage()]);
    const messages = await log();
    expect(within(messages).getByText('Hello Mira')).toBeInTheDocument();
    expect(within(messages).getByText('Read')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Ana' })).toBeInTheDocument();
    expect(document.title).toBe('Chat with Ana · RefChat');
    await waitFor(() => expect(sentBody(fetchMock, 'PUT /chat/message/mark-as-read')).toEqual({ senderId: ID, receiverId: ME }));
    expect(sentBody(fetchMock, 'POST /chat/message/add-chat-users')).toEqual({ userOne: 'Mira', userTwo: 'Ana' });
    // Read now: the Chat link has no count.
    await waitFor(() => expect(screen.queryAllByRole('link', { name: /unread/ })).toHaveLength(0));
  });

  it('sends with Enter, adds a line with Shift+Enter, and shows the message when it comes back', async () => {
    const { fetchMock, socket } = openChat([testMessage({ isRead: true })], { 'POST /chat/message': { body: { conversationId: 'c1' } } });
    const user = userEvent.setup();
    const field = await screen.findByRole('textbox', { name: 'Message Ana' });
    await user.type(field, 'Hi{Shift>}{Enter}{/Shift}there{Enter}');
    await waitFor(() =>
      expect(sentBody(fetchMock, 'POST /chat/message')).toMatchObject({
        conversationId: 'c1',
        receiverId: ID,
        receiverUsername: 'Ana',
        receiverProfilePicture: 'https://media.example/ana.png',
        body: 'Hi\nthere',
        selectedImage: '',
        isRead: false
      })
    );
    await waitFor(() => expect(field).toHaveValue(''));
    act(() => socket.receive('message received', myMessage({ _id: 'm9', body: 'Hi\nthere', createdAt: new Date().toISOString() })));
    expect(within(await log()).getByText(/Hi\s+there/)).toBeInTheDocument();
  });

  it('sends a message as read when the other person has the conversation open', async () => {
    const { fetchMock, socket } = openChat([testMessage({ isRead: true })], { 'POST /chat/message': { body: { conversationId: 'c1' } } });
    const user = userEvent.setup();
    const field = await screen.findByRole('textbox', { name: 'Message Ana' });
    act(() => socket.receive('add chat users', [{ userOne: 'Ana', userTwo: 'Mira' }]));
    await user.type(field, 'You are here{Enter}');
    await waitFor(() => expect(sentBody(fetchMock, 'POST /chat/message')).toMatchObject({ body: 'You are here', isRead: true }));
  });

  it('keeps the draft when sending fails', async () => {
    openChat([testMessage({ isRead: true })], { 'POST /chat/message': { status: 500, body: { message: 'Server error. Try again.' } } });
    const user = userEvent.setup();
    const field = await screen.findByRole('textbox', { name: 'Message Ana' });
    await user.type(field, 'Still here{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(field).toHaveValue('Still here');
  });

  it('asks for something to send', async () => {
    openChat([]);
    const user = userEvent.setup();
    expect(await screen.findByText('No messages yet. Say hello to Ana.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Write a message or add a photo.');
  });

  it('says only that you can’t message someone across a block', async () => {
    openChat([], { [`GET /chat/message/user/${ID}`]: { status: 403, body: { message: 'You cannot message this user' } } });
    expect(await screen.findByText('You can’t message this person')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Message Ana' })).toBeNull();
  });

  it('shows a new message from the other person at once, and marks it read', async () => {
    const { fetchMock, socket } = openChat([testMessage({ isRead: true })]);
    await log();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
    act(() => socket.receive('message received', testMessage({ _id: 'm5', body: 'Are you there?', createdAt: new Date().toISOString() })));
    expect(within(await log()).getByText('Are you there?')).toBeInTheDocument();
    await waitFor(() => expect(sentBody(fetchMock, 'PUT /chat/message/mark-as-read')).toEqual({ senderId: ID, receiverId: ME }));
  });

  it('reacts to a message, and takes the reaction back', async () => {
    const { fetchMock } = openChat([testMessage({ isRead: true })], { 'PUT /chat/message/reaction': { body: {} } });
    const user = userEvent.setup();
    const message = within(await log())
      .getByText('Hello Mira')
      .closest('li')!;
    await user.click(within(message).getByRole('button', { name: 'React' }));
    await user.click(within(message).getByRole('button', { name: 'Love' }));
    expect(within(message).getByText('Love from you')).toBeInTheDocument();
    expect(sentBody(fetchMock, 'PUT /chat/message/reaction')).toEqual({
      conversationId: 'c1',
      messageId: 'm1',
      reaction: 'love',
      type: 'add'
    });
    await waitFor(() => expect(within(message).getByRole('button', { name: 'React' })).toBeEnabled());
    await user.click(within(message).getByRole('button', { name: 'React' }));
    await user.click(within(message).getByRole('button', { name: 'Love', pressed: true }));
    expect(within(message).queryByText('Love from you')).toBeNull();
  });

  it('deletes one’s own message for everyone after a confirmation, or for oneself', async () => {
    const { fetchMock } = openChat(
      [myMessage({ _id: 'a', body: 'First' }), myMessage({ _id: 'b', body: 'Second' }), testMessage({ isRead: true })],
      {
        [`DELETE /chat/message/mark-as-deleted/a/${ME}/${ID}/deleteForEveryone`]: { body: {} },
        [`DELETE /chat/message/mark-as-deleted/b/${ME}/${ID}/deleteForMe`]: { body: {} }
      }
    );
    const user = userEvent.setup();
    const messages = await log();
    // Only one's own messages can be deleted.
    expect(within(within(messages).getByText('Hello Mira').closest('li')!).queryByRole('button', { name: 'Message actions' })).toBeNull();

    const first = within(messages).getByText('First').closest('li')!;
    await user.click(within(first).getByRole('button', { name: 'Message actions' }));
    await user.click(within(first).getByRole('button', { name: 'Delete for everyone' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this message for everyone?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete for everyone' }));
    expect(await within(first).findByText('Message deleted')).toBeInTheDocument();

    const second = within(messages).getByText('Second').closest('li')!;
    await user.click(within(second).getByRole('button', { name: 'Message actions' }));
    await user.click(within(second).getByRole('button', { name: 'Delete for me' }));
    expect(await within(second).findByText('Message deleted')).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toHaveLength(2);
  });

  it('shows the other person’s message they deleted only for themselves, and live deletions for everyone', async () => {
    const { socket } = openChat([testMessage({ deleteForMe: true, isRead: true }), testMessage({ _id: 'm2', body: 'Oops', isRead: true })]);
    const messages = await log();
    expect(within(messages).getByText('Hello Mira')).toBeInTheDocument();
    act(() =>
      socket.receive('message deleted', testMessage({ _id: 'm2', body: 'Oops', isRead: true, deleteForMe: true, deleteForEveryone: true }))
    );
    await waitFor(() => expect(within(messages).queryByText('Oops')).toBeNull());
    expect(within(messages).getByText('Message deleted')).toBeInTheDocument();
  });
});
