import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/layout/AppShell';
import { GuestOnly, RequireAuth } from '@/session/guards';
import { SESSION_KEY } from '@/session/queryClient';
import { fakeApi } from '@/test/fetch';
import { renderRoutes } from '@/test/render';

afterEach(() => vi.unstubAllGlobals());

const routes = [
  { path: '/login', element: <GuestOnly>Sign-in page</GuestOnly> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <h1>Home</h1> },
      { path: 'photos', element: <h1>Photos</h1> },
      { path: 'settings', element: <h1>Settings</h1> }
    ]
  }
];

describe('AppShell', () => {
  it('marks the current page in the index and in the bottom navigation', async () => {
    renderRoutes(routes, { path: '/photos' });
    const index = await screen.findByRole('navigation', { name: 'Index' });
    expect(within(index).getByRole('link', { name: 'Photos' })).toHaveAttribute('aria-current', 'page');
    expect(within(index).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    expect(within(index).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/people/Mira');
    const bottom = screen.getByRole('navigation', { name: 'Main' });
    expect(
      within(bottom)
        .getAllByRole('link')
        .map((link) => link.textContent)
    ).toEqual(['Home', 'Search', 'Write', 'Chat', 'Activity']);
  });

  it('opens the account menu, goes to Settings, and closes it on Escape', async () => {
    const user = userEvent.setup();
    const { router } = renderRoutes(routes, { path: '/' });
    const trigger = await screen.findByRole('button', { name: 'Mira, account menu' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    expect(router.state.location.pathname).toBe('/settings');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('searches people from the header', async () => {
    const user = userEvent.setup();
    const { router } = renderRoutes(routes, { path: '/' });
    await user.type(await screen.findByRole('searchbox', { name: 'Search people' }), 'mira{Enter}');
    expect(router.state.location.pathname).toBe('/search');
    expect(router.state.location.search).toBe('?q=mira');
  });

  it('has a skip link to the main content', async () => {
    renderRoutes(routes, { path: '/' });
    expect(await screen.findByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'content');
  });

  it('signs out: the session ends, other cached data goes, and the sign-in page shows', async () => {
    const fetchMock = fakeApi({ 'GET /signout': { body: { message: 'Logout successful' } } });
    const user = userEvent.setup();
    const { router, queryClient } = renderRoutes(routes, { path: '/photos' });
    queryClient.setQueryData(['posts', 'all'], ['a post']);
    await user.click(await screen.findByRole('button', { name: 'Mira, account menu' }));
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Sign-in page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/signout'))).toHaveLength(1);
    expect(queryClient.getQueryData(SESSION_KEY)).toBeNull();
    expect(queryClient.getQueryData(['posts', 'all'])).toBeUndefined();
  });
});
