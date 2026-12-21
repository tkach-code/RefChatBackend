import { createBrowserRouter, type RouteObject } from 'react-router';
import { ActivityPage } from '@/activity/ActivityPage';
import { ForgotPasswordPage } from '@/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/auth/ResetPasswordPage';
import { SignInPage } from '@/auth/SignInPage';
import { SignUpPage } from '@/auth/SignUpPage';
import { HomePage, PhotosPage, VideosPage } from '@/feed/feedRoutes';
import { ChatIndex, ChatLayout } from '@/chat/ChatPage';
import { ChatThreadPage } from '@/chat/ChatThread';
import { AppShell } from '@/layout/AppShell';
import { EditNotePage, NewNotePage, NotePage } from '@/notes/notePages';
import { AuthLayout } from '@/pages/AuthLayout';
import { PeoplePage } from '@/people/PeoplePage';
import { FollowingRedirect, ProfileFollowers, ProfileFollowing, ProfileLayout, ProfileNotes, ProfilePhotos } from '@/people/ProfilePage';
import { SearchPage } from '@/people/SearchPage';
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
          { path: 'people', element: <PeoplePage /> },
          {
            path: 'people/:username',
            element: <ProfileLayout />,
            children: [
              { index: true, element: <ProfileNotes /> },
              { path: 'photos', element: <ProfilePhotos /> },
              { path: 'followers', element: <ProfileFollowers /> },
              { path: 'following', element: <ProfileFollowing /> }
            ]
          },
          { path: 'following', element: <FollowingRedirect /> },
          { path: 'search', element: <SearchPage /> },
          {
            path: 'chat',
            element: <ChatLayout />,
            children: [
              { index: true, element: <ChatIndex /> },
              { path: ':username', element: <ChatThreadPage /> }
            ]
          },
          { path: 'activity', element: <ActivityPage /> },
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
