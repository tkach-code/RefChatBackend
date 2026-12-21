import { createBrowserRouter, type RouteObject } from 'react-router';
import { ForgotPasswordPage } from '@/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/auth/ResetPasswordPage';
import { SignInPage } from '@/auth/SignInPage';
import { SignUpPage } from '@/auth/SignUpPage';
import { HomePage, PhotosPage, VideosPage } from '@/feed/feedRoutes';
import { AppShell } from '@/layout/AppShell';
import { EditNotePage, NewNotePage, NotePage } from '@/notes/notePages';
import { AuthLayout } from '@/pages/AuthLayout';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { Placeholder } from '@/pages/Placeholder';
import { RouteError } from '@/pages/RouteError';
import { GuestOnly, RequireAuth } from '@/session/guards';

// The screens of design.md, section 5. Placeholders are replaced section by section (ui/PLAN.md).
export const routes: RouteObject[] = [
  {
    ErrorBoundary: RouteError,
    children: [
      {
        element: (
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <HomePage /> },
          { path: 'photos', element: <PhotosPage /> },
          { path: 'videos', element: <VideosPage /> },
          { path: 'notes/new', element: <NewNotePage /> },
          { path: 'notes/:postId', element: <NotePage /> },
          { path: 'notes/:postId/edit', element: <EditNotePage /> },
          { path: 'people', element: <Placeholder title="People" /> },
          { path: 'people/:username', element: <Placeholder title="Profile" /> },
          { path: 'people/:username/followers', element: <Placeholder title="Followers" /> },
          { path: 'following', element: <Placeholder title="Following" /> },
          { path: 'search', element: <Placeholder title="Search" /> },
          { path: 'chat', element: <Placeholder title="Chat" /> },
          { path: 'chat/:username', element: <Placeholder title="Conversation" /> },
          { path: 'activity', element: <Placeholder title="Activity" /> },
          { path: 'settings', element: <Placeholder title="Settings" /> },
          { path: '*', element: <NotFoundPage /> }
        ]
      },
      {
        element: (
          <GuestOnly>
            <AuthLayout />
          </GuestOnly>
        ),
        children: [
          { path: 'login', element: <SignInPage /> },
          { path: 'signup', element: <SignUpPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
          // The API's reset email links to CLIENT_URL/reset-password?token=...
          { path: 'reset-password', element: <ResetPasswordPage /> }
        ]
      }
    ]
  }
];

export const createRouter = () => createBrowserRouter(routes);
