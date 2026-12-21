import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { describe, expect, it } from 'vitest';
import type { Post } from '@/api/types';
import { config } from '@/config';
import { Note } from '@/notes/Note';
import { testPost } from '@/test/posts';

function renderNote(post: Post) {
  const router = createMemoryRouter([{ path: '/', element: <Note post={post} /> }]);
  return render(<RouterProvider router={router} />);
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
    expect(screen.getByText('4 reactions')).toBeInTheDocument();
    expect(screen.getByText('1 comment')).toBeInTheDocument();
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
