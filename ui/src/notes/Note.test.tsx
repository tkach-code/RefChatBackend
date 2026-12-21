import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Post } from '@/api/types';
import { config } from '@/config';
import { Note } from '@/notes/Note';
import { fakeApi } from '@/test/fetch';
import { testPost } from '@/test/posts';
import { renderRoutes } from '@/test/render';

beforeEach(() => {
  fakeApi({ 'GET /post/reactions/username/Mira': { body: { reactions: [] } } });
});
afterEach(() => vi.unstubAllGlobals());

function renderNote(post: Post) {
  return renderRoutes([{ path: '/', element: <Note post={post} /> }]);
}

describe('Note', () => {
  it('shows who wrote it, when, and the text with its line breaks', () => {
    renderNote(testPost({ _id: 'n1', post: 'First line\nSecond line', feelings: 'happy', createdAt: new Date().toISOString() }));
    const note = screen.getByRole('article', { name: 'Note by Ana' });
    expect(within(note).getByRole('link', { name: 'Ana' })).toHaveAttribute('href', '/people/Ana');
    expect(within(note).getByRole('link', { name: 'Just now' })).toHaveAttribute('href', '/notes/n1');
    expect(within(note).getByText('feeling happy')).toBeInTheDocument();
    expect(within(note).getByText(/First line/).textContent).toBe('First line\nSecond line');
  });

  it('labels Followers and Private notes, not Public ones', () => {
    const { unmount } = renderNote(testPost({ privacy: 'Followers' }));
    expect(screen.getByText('Followers only')).toBeInTheDocument();
    unmount();
    renderNote(testPost({ privacy: 'Private' }));
    expect(screen.getByText('Only you')).toBeInTheDocument();
  });

  it('counts reactions of every type and comments', () => {
    renderNote(testPost({ commentsCount: 1, reactions: { like: 2, love: 1, happy: 0, wow: 0, sad: 0, angry: 1 } }));
    expect(screen.getByRole('button', { name: '4 reactions' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 comment' })).toHaveAttribute('href', `/notes/${testPost({})._id}#comments`);
  });

  it('tints the text only when ink stays readable on the color', () => {
    const { unmount } = renderNote(testPost({ post: 'On sage', bgColor: '#e4ecdf' }));
    expect(screen.getByText('On sage')).toHaveStyle({ background: '#e4ecdf' });
    unmount();
    renderNote(testPost({ post: 'On red', bgColor: '#f44336' }));
    expect(screen.getByText('On red').getAttribute('style')).toBeNull();
  });

  it('shows an image through the gateway, labelled with whose it is', () => {
    renderNote(testPost({ imgId: 'posts/abc.png', imgVersion: '9' }));
    const button = screen.getByRole('button', { name: 'Photo shared by Ana, open full size' });
    expect(button.querySelector('img')).toHaveAttribute('src', `${config.gatewayUrl}/media/t/posts/abc.png?v=9`);
  });
});
