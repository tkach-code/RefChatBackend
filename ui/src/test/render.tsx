import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { OwnUser } from '@/api/types';
import { RealtimeContext } from '@/realtime/realtimeContext';
import { createQueryClient, SESSION_KEY } from '@/session/queryClient';
import { SessionProvider } from '@/session/SessionProvider';
import { FakeSocket } from './socket';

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
  /** The live connection (default: a new FakeSocket, returned as `socket`). */
  socket?: FakeSocket;
}

/**
 * Renders routes in a memory router with the app's providers, the session already known (no request),
 * and a fake live connection whose server events the test sends (socket.receive).
 */
export function renderRoutes(routes: RouteObject[], { user = testUser, path = '/', socket = new FakeSocket() }: Options = {}) {
  const queryClient = createQueryClient();
  // No automatic retries in tests: a failure shows at once (the retry rule has its own test).
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  queryClient.setQueryData(SESSION_KEY, user);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RealtimeContext.Provider value={{ socket: socket.asSocket(), status: 'connected' }}>
          <RouterProvider router={router} />
        </RealtimeContext.Provider>
      </SessionProvider>
    </QueryClientProvider>
  );
  return { ...result, router, queryClient, socket };
}
