import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { OwnUser } from '@/api/types';
import { createQueryClient, SESSION_KEY } from '@/session/queryClient';
import { SessionProvider } from '@/session/SessionProvider';

export const testUser: OwnUser = {
  _id: '60263f14648fed5246e322d9',
  uId: '1621613119252066',
  username: 'Mira',
  email: 'mira@example.com',
  avatarColor: '#a43d32',
  profilePicture: '',
  postsCount: 0,
  followersCount: 0,
  followingCount: 0,
  work: '',
  school: '',
  quote: '',
  location: '',
  social: { facebook: '', instagram: '', twitter: '', youtube: '' },
  bgImageId: '',
  bgImageVersion: '',
  blocked: [],
  notifications: { messages: true, reactions: true, comments: true, follows: true }
};

interface Options {
  /** The signed-in user, or null for signed out (default: testUser). */
  user?: OwnUser | null;
  path?: string;
}

/**
 * Renders routes in a memory router with the app's providers, the session already known (no request),
 * and no live connection.
 */
export function renderRoutes(routes: RouteObject[], { user = testUser, path = '/' }: Options = {}) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(SESSION_KEY, user);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </QueryClientProvider>
  );
  return { ...result, router, queryClient };
}
