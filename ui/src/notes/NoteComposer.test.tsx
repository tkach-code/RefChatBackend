import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoteComposer } from '@/notes/NoteComposer';
import { fakeApi, sentBody } from '@/test/fetch';
import { testPost } from '@/test/posts';
import { renderRoutes } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const composerAt = (element: React.ReactNode) => [
  { path: '/', element },
  { path: '/elsewhere', element: <p>Somewhere else</p> }
];

describe('NoteComposer', () => {
  it('asks for something to publish', async () => {
    const fetchMock = fakeApi({});
    const user = userEvent.setup();
    renderRoutes(composerAt(<NoteComposer />));
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Write something, or add a photo or video.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('publishes text with its feeling, paper and audience, then clears', async () => {
    const fetchMock = fakeApi({ 'POST /post': { status: 201, body: {} } });
    const onDone = vi.fn();
    const user = userEvent.setup();
    renderRoutes(composerAt(<NoteComposer onDone={onDone} />));
    await user.type(screen.getByRole('textbox', { name: 'What’s on your mind?' }), 'Morning light');
    await user.click(screen.getByRole('radio', { name: 'grateful' }));
    await user.click(screen.getByRole('radio', { name: 'Sage' }));
    await user.click(screen.getByRole('radio', { name: 'Followers' }));
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Your note is published.');
    expect(sentBody(fetchMock, 'POST /post')).toMatchObject({
      post: 'Morning light',
      feelings: 'grateful',
      bgColor: '#e4ecdf',
      privacy: 'Followers',
      gifUrl: ''
    });
    expect(screen.getByRole('textbox', { name: 'What’s on your mind?' })).toHaveValue('');
    expect(onDone).toHaveBeenCalled();
  });

  it('keeps the draft when publishing fails, and explains a too-large request', async () => {
    fakeApi({ 'POST /post': { status: 413 } });
    const user = userEvent.setup();
    renderRoutes(composerAt(<NoteComposer />));
    await user.type(screen.getByRole('textbox', { name: 'What’s on your mind?' }), 'A long thought');
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That is too large to send. Files can be up to 36 MB; other requests up to 1 MB. Your note is still here.'
    );
    expect(screen.getByRole('textbox', { name: 'What’s on your mind?' })).toHaveValue('A long thought');
  });

  it('refuses a file over the limit before sending it', async () => {
    fakeApi({});
    const user = userEvent.setup();
    renderRoutes(composerAt(<NoteComposer />));
    const big = Object.defineProperty(new File(['x'], 'big.png', { type: 'image/png' }), 'size', { value: 40 * 1024 * 1024 });
    await user.upload(screen.getByLabelText('Add a photo or video'), big);
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a file of 36 MB or less.');
  });

  it('edits a note, keeping its photo unless removed', async () => {
    const post = testPost({
      _id: 'p1',
      userId: '60263f14648fed5246e322d9',
      post: 'Before',
      imgId: 'posts/a.png',
      imgVersion: '3',
      privacy: 'Followers'
    });
    const fetchMock = fakeApi({ 'PUT /post/p1': [{ body: {} }, { body: {} }] });
    const user = userEvent.setup();
    const { unmount } = renderRoutes(composerAt(<NoteComposer post={post} />));
    const text = screen.getByRole('textbox', { name: 'Note' });
    await user.clear(text);
    await user.type(text, 'After');
    expect(screen.getByRole('radio', { name: 'Followers' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(sentBody(fetchMock, 'PUT /post/p1')).toMatchObject({
        post: 'After',
        imgId: 'posts/a.png',
        imgVersion: '3',
        privacy: 'Followers'
      })
    );
    unmount();

    fetchMock.mockClear();
    renderRoutes(composerAt(<NoteComposer post={post} />));
    await user.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(screen.getByText('The photo will be removed.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(sentBody(fetchMock, 'PUT /post/p1')).toMatchObject({ post: 'Before', imgId: '', imgVersion: '' }));
  });

  it('asks before leaving unsaved text', async () => {
    fakeApi({});
    const user = userEvent.setup();
    const { router } = renderRoutes(composerAt(<NoteComposer />));
    await user.type(screen.getByRole('textbox', { name: 'What’s on your mind?' }), 'Half a thought');
    void router.navigate('/elsewhere');
    const dialog = await screen.findByRole('dialog', { name: 'Leave without publishing?' });
    await user.click(screen.getByRole('button', { name: 'Keep writing' }));
    expect(dialog).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    void router.navigate('/elsewhere');
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('Somewhere else')).toBeInTheDocument();
  });
});
