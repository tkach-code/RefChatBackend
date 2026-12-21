import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/routes';
import { fakeApi, sentBody, type FakeReply } from '@/test/fetch';
import { testPost } from '@/test/posts';
import { renderRoutes, testUser } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const mine = testPost({ _id: 'p1', userId: testUser._id, username: testUser.username, post: 'My note', commentsCount: 2 });
const comment = (id: string, username: string, text: string) => ({
  _id: id,
  postId: 'p1',
  username,
  avatarColor: '#38644b',
  profilePicture: '',
  comment: text,
  createdAt: new Date().toISOString()
});

function openNote(replies: Record<string, FakeReply | FakeReply[]> = {}) {
  const fetchMock = fakeApi({
    'GET /post/p1': { body: { post: mine } },
    // Newest first, as the API sends them.
    'GET /post/comments/p1': { body: { comments: [comment('c2', 'Bo', 'Second'), comment('c1', 'Ana', 'First')] } },
    'GET /post/commentsnames/p1': { body: { comments: { count: 2, names: ['Bo', 'Ana', 'Bo'] } } },
    'GET /post/reactions/username/Mira': { body: { reactions: [] } },
    'GET /post/single/reaction/username/Mira/p1': { body: { reactions: {}, count: 0 } },
    ...replies
  });
  return { ...renderRoutes(routes, { path: '/notes/p1' }), fetchMock };
}

describe('the note page', () => {
  it('shows the note and its comments, oldest first, with who commented', async () => {
    openNote();
    expect(await screen.findByRole('article', { name: `Note by ${testUser.username}` })).toHaveTextContent('My note');
    const list = await screen.findByRole('list', { name: 'Comments' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([expect.stringContaining('First'), expect.stringContaining('Second')]);
    expect(screen.getByText('Commented by Bo and Ana')).toBeInTheDocument();
  });

  it('adds a comment: sent, announced to the others, counted, and the list reloaded', async () => {
    const { fetchMock, socket } = openNote({ 'POST /post/comment': { body: {} } });
    const user = userEvent.setup();
    await screen.findByRole('list', { name: 'Comments' });
    await user.type(screen.getByRole('textbox', { name: 'Add a comment' }), 'Third');
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Add a comment' })).toHaveValue(''));
    expect(sentBody(fetchMock, 'POST /post/comment')).toMatchObject({ postId: 'p1', comment: 'Third' });
    expect(socket.sent).toContainEqual(
      expect.objectContaining({ event: 'comment', args: [expect.objectContaining({ postId: 'p1', comment: 'Third' })] })
    );
    expect(screen.getByText('3 comments')).toBeInTheDocument();
  });

  it('reloads the post and comments when someone else comments', async () => {
    const { fetchMock, socket } = openNote();
    await screen.findByRole('list', { name: 'Comments' });
    const before = fetchMock.mock.calls.length;
    act(() => socket.receive('update comment', { postId: 'p1', comment: 'From Bo' }));
    await waitFor(() => {
      const paths = fetchMock.mock.calls.slice(before).map(([url]) => new URL(String(url)).pathname);
      expect(paths).toEqual(expect.arrayContaining(['/api/v1/post/p1', '/api/v1/post/comments/p1']));
    });
  });

  it('says a missing or hidden note isn’t available, without saying which', async () => {
    fakeApi({ 'GET /post/p1': { status: 404, body: { message: 'Post not found' } } });
    renderRoutes(routes, { path: '/notes/p1' });
    expect(await screen.findByText('This note isn’t available')).toBeInTheDocument();
  });

  it('lets the author delete the note after confirming, then goes home', async () => {
    const { fetchMock, router } = openNote({ 'DELETE /post/p1': { body: {} }, 'GET /post/all/1': { body: { posts: [] } } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Note actions' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this note?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete note' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true);
  });

  it('offers no Edit or Delete on someone else’s note', async () => {
    fakeApi({
      'GET /post/p1': { body: { post: { ...mine, userId: 'someone', username: 'Ana' } } },
      'GET /post/comments/p1': { body: { comments: [] } },
      'GET /post/commentsnames/p1': { body: { comments: [] } },
      'GET /post/reactions/username/Mira': { body: { reactions: [] } },
      'GET /post/single/reaction/username/Mira/p1': { body: { reactions: {}, count: 0 } }
    });
    renderRoutes(routes, { path: '/notes/p1' });
    await screen.findByRole('article', { name: 'Note by Ana' });
    expect(screen.queryByRole('button', { name: 'Note actions' })).toBeNull();
    expect(await screen.findByText('No comments yet.')).toBeInTheDocument();
  });
});
