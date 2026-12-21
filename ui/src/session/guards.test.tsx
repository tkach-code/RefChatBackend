import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuestOnly, RequireAuth } from '@/session/guards';
import { safeNext } from '@/session/next';
import { renderRoutes } from '@/test/render';

const routes = [
  { path: '/people', element: <RequireAuth>People page</RequireAuth> },
  { path: '/', element: <RequireAuth>Home page</RequireAuth> },
  { path: '/login', element: <GuestOnly>Sign-in page</GuestOnly> }
];

describe('RequireAuth', () => {
  it('shows the page to a signed-in user', async () => {
    renderRoutes(routes, { path: '/people' });
    expect(await screen.findByText('People page')).toBeInTheDocument();
  });

  it('sends a signed-out user to sign in, with the way back', async () => {
    const { router } = renderRoutes(routes, { user: null, path: '/people?tab=all' });
    expect(await screen.findByText('Sign-in page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent('/people?tab=all')}`);
  });

  it('does not add a way back to Home', async () => {
    const { router } = renderRoutes(routes, { user: null, path: '/' });
    await screen.findByText('Sign-in page');
    expect(router.state.location.search).toBe('');
  });
});

describe('GuestOnly', () => {
  it('sends a signed-in user on to where they were going', async () => {
    renderRoutes(routes, { path: '/login?next=%2Fpeople' });
    expect(await screen.findByText('People page')).toBeInTheDocument();
  });
});

describe('safeNext', () => {
  it('keeps paths inside the app and drops anything else', () => {
    expect(safeNext('/people/mira')).toBe('/people/mira');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext(null)).toBe('/');
  });
});
