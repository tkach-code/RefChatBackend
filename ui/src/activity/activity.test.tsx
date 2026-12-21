import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/routes';
import { fakeApi, type FakeReply } from '@/test/fetch';
import { testNotification } from '@/test/notifications';
import { testPost } from '@/test/posts';
import { renderRoutes, testUser } from '@/test/render';
import { describeNotification } from './notifications';

afterEach(() => vi.unstubAllGlobals());

const comment = testNotification({ createdAt: '2026-12-21T09:00:00Z' });
const reaction = testNotification({
  _id: 'n2',
  notificationType: 'reactions',
  reaction: 'love',
  comment: '',
  imgId: 'posts/a.png',
  imgVersion: '7',
  createdAt: '2026-12-21T10:00:00Z'
});
const follow = testNotification({
  _id: 'n3',
  notificationType: 'follows',
  entityId: 'u9',
  comment: '',
  post: '',
  read: true,
  createdAt: '2026-12-20T10:00:00Z'
});

function openActivity(replies: Record<string, FakeReply | FakeReply[]> = {}) {
  const fetchMock = fakeApi({
    'GET /notifications': { body: { notifications: [comment, follow, reaction] } },
    'GET /chat/message/conversation-list': { body: { list: [] } },
    ...replies
  });
  return { ...renderRoutes(routes, { path: '/activity' }), fetchMock };
}

const list = () => screen.findByRole('list', { name: 'Notifications' });
const calls = (fetchMock: ReturnType<typeof fakeApi>, method: string) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === method).map(([input]) => new URL(String(input)).pathname);

describe('activity', () => {
  it('says what happened in the notebook’s words', () => {
    expect(describeNotification(comment)).toEqual({
      text: 'Ana commented on your note',
      excerpt: 'Lovely light',
      to: '/notes/p1#comments'
    });
    expect(describeNotification(reaction)).toMatchObject({
      text: 'Ana reacted to your note with Love',
      excerpt: 'Morning walk by the river',
      to: '/notes/p1'
    });
    expect(describeNotification(follow)).toMatchObject({ text: 'Ana started following you', to: '/people/Ana' });
  });

  it('lists notifications newest first, marks the unread ones in words, and counts them on the Activity link', async () => {
    openActivity();
    const items = within(await list()).getAllByRole('listitem');
    expect(items.map((item) => within(item).getByRole('link').textContent)).toEqual([
      'Ana reacted to your note with Love',
      'Ana commented on your note',
      'Ana started following you'
    ]);
    expect(within(items[0]).getByText('Unread')).toBeInTheDocument();
    expect(within(items[1]).getByText('“Lovely light”')).toBeInTheDocument();
    expect(within(items[2]).queryByText('Unread')).toBeNull();
    expect(screen.getByText('2 unread')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Activity (2 unread)' }).length).toBeGreaterThan(0);
  });

  it('marks a notification read when it is opened, and leads to the note', async () => {
    const { fetchMock, router } = openActivity({
      'PUT /notification/n1': { body: {} },
      'GET /post/p1': { body: { post: testPost({ _id: 'p1' }) } }
    });
    const user = userEvent.setup();
    await user.click(within(await list()).getByRole('link', { name: 'Ana commented on your note' }));
    expect(router.state.location.pathname).toBe('/notes/p1');
    expect(router.state.location.hash).toBe('#comments');
    expect(calls(fetchMock, 'PUT')).toEqual(['/api/v1/notification/n1']);
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Activity (1 unread)' }).length).toBeGreaterThan(0));
  });

  it('marks read without opening, and undoes it when the API refuses', async () => {
    openActivity({ 'PUT /notification/n2': { status: 500, body: {} } });
    const user = userEvent.setup();
    const item = within(await list()).getAllByRole('listitem')[0];
    await user.click(within(item).getByRole('button', { name: 'Mark as read' }));
    await waitFor(() => expect(within(item).getByText('Unread')).toBeInTheDocument());
  });

  it('deletes a notification', async () => {
    const { fetchMock } = openActivity({ 'DELETE /notification/n3': { body: {} } });
    const user = userEvent.setup();
    const item = within(await list()).getAllByRole('listitem')[2];
    await user.click(within(item).getByRole('button', { name: 'Delete notification' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Ana started following you' })).toBeNull());
    expect(calls(fetchMock, 'DELETE')).toEqual(['/api/v1/notification/n3']);
  });

  it('takes the whole list from a live insert, and live read and delete from other tabs', async () => {
    const { socket } = openActivity();
    await list();
    const fresh = testNotification({ _id: 'n4', comment: 'Just now', createdAt: new Date().toISOString() });
    act(() => socket.receive('insert notification', [comment, fresh], { userTo: testUser._id }));
    await waitFor(() => expect(screen.getByText('“Just now”')).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Ana started following you' })).toBeNull();
    act(() => socket.receive('update notification', 'n4'));
    await waitFor(() => expect(screen.getByText('1 unread')).toBeInTheDocument());
    act(() => socket.receive('delete notification', 'n1'));
    await waitFor(() => expect(screen.queryByText('“Lovely light”')).toBeNull());
  });

  it('keeps what this tab marked read when a list from before arrives', async () => {
    const { socket } = openActivity({ 'PUT /notification/n1': { body: {} } });
    const user = userEvent.setup();
    const item = within(await list()).getAllByRole('listitem')[1];
    await user.click(within(item).getByRole('button', { name: 'Mark as read' }));
    act(() => socket.receive('insert notification', [comment], { userTo: testUser._id }));
    await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0));
    expect(screen.queryByText('Unread')).toBeNull();
  });

  it('says when there is nothing yet', async () => {
    fakeApi({ 'GET /notifications': { body: { notifications: [] } }, 'GET /chat/message/conversation-list': { body: { list: [] } } });
    renderRoutes(routes, { path: '/activity' });
    expect(await screen.findByText('Nothing here yet.')).toBeInTheDocument();
  });
});
