import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/routes';
import { fakeApi } from '@/test/fetch';
import { testPost } from '@/test/posts';
import { renderRoutes, testUser } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

// The user's reactions, read once for the React buttons.
const noReactions = { 'GET /post/reactions/username/Mira': { body: { reactions: [] } } };

const page = (count: number, from: number) =>
  Array.from({ length: count }, (_, i) => testPost({ _id: `p${from + i}`, post: `Note number ${from + i}` }));

const notes = () => within(screen.getByRole('list', { name: 'Home notes' })).getAllByRole('article');

describe('Home feed', () => {
  it('shows a page of notes and loads more on request', async () => {
    const fetchMock = fakeApi({
      'GET /post/all/1': { body: { posts: page(10, 1), totalPosts: 12 } },
      'GET /post/all/2': { body: { posts: page(2, 11), totalPosts: 12 } },
      'GET /post/all/3': { body: { posts: [], totalPosts: 12 } },
      ...noReactions
    });
    const user = userEvent.setup();
    renderRoutes(routes, { path: '/' });
    expect(await screen.findByText('Note number 1')).toBeInTheDocument();
    expect(notes()).toHaveLength(10);
    await user.click(screen.getByRole('button', { name: 'Load more notes' }));
    expect(await screen.findByText('Note number 12')).toBeInTheDocument();
    expect(notes()).toHaveLength(12);
    // A short page is not the end (posts can be deleted meanwhile); an empty one is.
    await user.click(screen.getByRole('button', { name: 'Load more notes' }));
    expect(await screen.findByText('The first page of the notebook')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more notes' })).toBeNull();
    expect(notes()).toHaveLength(12);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/post/all/'))).toHaveLength(3);
  });

  it('says the notebook is empty, with a way to write', async () => {
    fakeApi({ 'GET /post/all/1': { body: { posts: [], totalPosts: 0 } }, ...noReactions });
    renderRoutes(routes, { path: '/' });
    expect(await screen.findByText('Your notebook is empty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Write a note' })).toHaveAttribute('href', '/notes/new');
  });

  it('offers a retry when the feed fails to load', async () => {
    fakeApi({ 'GET /post/all/1': [{ status: 500 }, { body: { posts: page(1, 1) } }], ...noReactions });
    const user = userEvent.setup();
    renderRoutes(routes, { path: '/' });
    await user.click(await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 }));
    expect(await screen.findByText('Note number 1')).toBeInTheDocument();
  });

  it('holds new notes from others behind a Show button, and puts the user’s own on top at once', async () => {
    fakeApi({ 'GET /post/all/1': { body: { posts: page(2, 1) } }, ...noReactions });
    const user = userEvent.setup();
    const { socket } = renderRoutes(routes, { path: '/' });
    await screen.findByText('Note number 1');

    act(() => socket.receive('add post', testPost({ _id: 'other', post: 'From a friend' })));
    expect(await screen.findByRole('button', { name: 'Show 1 new note' })).toBeInTheDocument();
    expect(screen.queryByText('From a friend')).toBeNull();
    act(() =>
      socket.receive('add post', testPost({ _id: 'mine', userId: testUser._id, username: testUser.username, post: 'My own note' }))
    );
    await waitFor(() => expect(notes()[0]).toHaveTextContent('My own note'));

    await user.click(screen.getByRole('button', { name: 'Show 1 new note' }));
    await waitFor(() => expect(notes()[0]).toHaveTextContent('From a friend'));
    expect(screen.queryByRole('button', { name: /new note/ })).toBeNull();
  });

  it('changes an edited note in place and drops a deleted one', async () => {
    fakeApi({ 'GET /post/all/1': { body: { posts: page(3, 1) } }, ...noReactions });
    const { socket } = renderRoutes(routes, { path: '/' });
    await screen.findByText('Note number 2');
    act(() => socket.receive('update post', testPost({ _id: 'p2', post: 'Note number 2, edited' }), 'posts'));
    await waitFor(() => expect(notes()[1]).toHaveTextContent('Note number 2, edited'));
    act(() => socket.receive('delete post', 'p1'));
    await waitFor(() => expect(screen.queryByText('Note number 1')).toBeNull());
    expect(notes()).toHaveLength(2);
  });

  it('keeps the user’s own new note that arrives while the feed is still loading', async () => {
    let answer: (value: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith('/post/all/1')) {
          return new Promise<Response>((resolve) => (answer = resolve));
        }
        return new Response(JSON.stringify({ reactions: [] }), { status: 200 });
      })
    );
    const { socket } = renderRoutes(routes, { path: '/' });
    await screen.findByText('Loading notes…');
    act(() =>
      socket.receive('add post', testPost({ _id: 'mine', userId: testUser._id, username: testUser.username, post: 'Written at once' }))
    );
    // The page was read before the note existed.
    act(() => answer(new Response(JSON.stringify({ posts: page(1, 1) }), { status: 200 })));
    await waitFor(() => expect(notes()[0]).toHaveTextContent('Written at once'));
    expect(notes()).toHaveLength(2);
  });
});
