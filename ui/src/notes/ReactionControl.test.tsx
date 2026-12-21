import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useQuery } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '@/api/types';
import { Note } from '@/notes/Note';
import { postKey } from '@/notes/postCache';
import { fakeApi, sentBody, type FakeReply } from '@/test/fetch';
import { testPost } from '@/test/posts';
import { renderRoutes } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const post = testPost({ _id: 'p1', reactions: { like: 2, love: 0, happy: 0, wow: 0, sad: 0, angry: 0 } });

/** The note as the app shows it: from the query cache, which reactions change. */
function CachedNote({ post: shown }: { post: Post }) {
  const { data } = useQuery({ queryKey: postKey(shown._id), queryFn: () => shown });
  return data ? <Note post={data} /> : null;
}

function setup(mine: Record<string, string>, replies: Record<string, FakeReply | FakeReply[]>, shown: Post = post) {
  const fetchMock = fakeApi({
    'GET /post/reactions/username/Mira': {
      body: { reactions: Object.entries(mine).map(([postId, type]) => ({ postId, type, username: 'Mira' })) }
    },
    ...replies
  });
  const result = renderRoutes([{ path: '/', element: <CachedNote post={shown} /> }]);
  return { ...result, fetchMock };
}

describe('reactions on a note', () => {
  it('likes with one press, counts it at once, and tells the others', async () => {
    const { fetchMock, socket } = setup({}, { 'POST /post/reaction': { body: {} } });
    const user = userEvent.setup();
    const like = await screen.findByRole('button', { name: 'Like' });
    expect(like).toHaveAttribute('aria-pressed', 'false');
    await user.click(like);
    expect(await screen.findByRole('button', { name: 'Like', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3 reactions' })).toBeInTheDocument();
    await waitFor(() => expect(sentBody(fetchMock, 'POST /post/reaction')).toMatchObject({ postId: 'p1', type: 'like' }));
    await waitFor(() =>
      expect(socket.sent).toContainEqual(
        expect.objectContaining({ event: 'reaction', args: [expect.objectContaining({ postId: 'p1', type: 'like' })] })
      )
    );
  });

  it('takes the reaction back with a second press', async () => {
    const { fetchMock } = setup({ p1: 'like' }, { 'DELETE /post/reaction/p1/like/%7B%7D': { body: {} } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Like', pressed: true }));
    expect(await screen.findByRole('button', { name: 'Like', pressed: false })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1 reaction' })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true);
  });

  it('picks another type from More reactions, replacing the one before', async () => {
    const { fetchMock } = setup({ p1: 'like' }, { 'POST /post/reaction': { body: {} } });
    const user = userEvent.setup();
    await screen.findByRole('button', { name: 'Like', pressed: true });
    await user.click(screen.getByRole('button', { name: 'More reactions' }));
    const picker = screen.getByRole('group', { name: 'Reactions' });
    expect(within(picker).getAllByRole('button')).toHaveLength(6);
    await user.click(within(picker).getByRole('button', { name: 'Love' }));
    expect(await screen.findByRole('button', { name: 'Love', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 reactions' })).toBeInTheDocument();
    expect(sentBody(fetchMock, 'POST /post/reaction')).toMatchObject({ type: 'love' });
  });

  it('rolls back and says so when the API refuses', async () => {
    setup({}, { 'POST /post/reaction': { status: 500 } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Like' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your reaction wasn’t saved.');
    expect(screen.getByRole('button', { name: 'Like', pressed: false })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 reactions' })).toBeInTheDocument();
  });

  it('lists who reacted, by type', async () => {
    setup(
      {},
      {
        'GET /post/reactions/p1': {
          body: {
            reactions: [
              { postId: 'p1', type: 'like', username: 'Ana', profilePicture: '' },
              { postId: 'p1', type: 'love', username: 'Bo', profilePicture: '' }
            ],
            count: 2
          }
        }
      }
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '2 reactions' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reactions' });
    const people = await within(dialog).findByRole('list', { name: 'People who reacted' });
    expect(within(people).getAllByRole('listitem')).toHaveLength(2);
    await user.click(within(dialog).getByRole('button', { name: 'Love 1' }));
    expect(within(people).getAllByRole('listitem')).toHaveLength(1);
    expect(within(people).getByRole('link', { name: 'Bo' })).toHaveAttribute('href', '/people/Bo');
  });
});
