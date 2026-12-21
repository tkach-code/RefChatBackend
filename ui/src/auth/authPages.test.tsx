import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/routes';
import { fakeApi, sentBody } from '@/test/fetch';
import { renderRoutes, testUser } from '@/test/render';

vi.mock('@/auth/avatar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/avatar')>()),
  // jsdom has no canvas.
  drawAvatar: vi.fn((username: string, color: string) => `data:image/png;base64,${username}${color}`)
}));

afterEach(() => vi.unstubAllGlobals());

describe('Sign in', () => {
  it('checks the fields before sending anything', async () => {
    const fetchMock = fakeApi({});
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/login' });
    await user.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('textbox', { name: 'Username' })).toHaveAccessibleDescription('Enter a username.');
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs in and goes on to where the user was going', async () => {
    const fetchMock = fakeApi({ 'POST /signin': { body: { message: 'User login successfully', user: testUser } } });
    const user = userEvent.setup();
    const { router } = renderRoutes(routes, { user: null, path: '/login?next=%2Fpeople' });
    await user.type(await screen.findByRole('textbox', { name: 'Username' }), 'mira');
    await user.type(screen.getByLabelText('Password'), 'qwerty1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/people'));
    expect(sentBody(fetchMock, 'POST /signin')).toEqual({ username: 'mira', password: 'qwerty1' });
    expect(await screen.findByRole('button', { name: 'Mira, account menu' })).toBeInTheDocument();
  });

  it('says plainly when the username or password is wrong, and keeps what was typed', async () => {
    fakeApi({ 'POST /signin': { status: 400, body: { message: 'Invalid credentials', statusCode: 400 } } });
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/login' });
    await user.type(await screen.findByRole('textbox', { name: 'Username' }), 'mira');
    await user.type(screen.getByLabelText('Password'), 'wrong1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The username or password is incorrect.');
    expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('mira');
  });

  it('explains the gateway’s rate limit', async () => {
    fakeApi({ 'POST /signin': { status: 429, body: { message: 'Too many requests: try again later' } } });
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/login' });
    await user.type(await screen.findByRole('textbox', { name: 'Username' }), 'mira');
    await user.type(screen.getByLabelText('Password'), 'qwerty1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests. Wait a minute, then try again.');
  });
});

describe('Sign up', () => {
  it('creates the account with a drawn avatar on the chosen color, then loads the new session', async () => {
    const fetchMock = fakeApi({
      'POST /signup': { status: 201, body: { message: 'User created successfully' } },
      'GET /currentuser': { body: { isUser: true, user: testUser, token: 't' } }
    });
    const user = userEvent.setup();
    const { router } = renderRoutes(routes, { user: null, path: '/signup' });
    await user.type(await screen.findByRole('textbox', { name: 'Username' }), 'mira');
    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'mira@example.com');
    await user.type(screen.getByLabelText('Password'), 'qwerty1');
    await user.click(screen.getByRole('radio', { name: 'Pine' }));
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(sentBody(fetchMock, 'POST /signup')).toEqual({
      username: 'mira',
      email: 'mira@example.com',
      password: 'qwerty1',
      avatarColor: '#38644b',
      avatarImage: 'data:image/png;base64,mira#38644b'
    });
  });

  it('says when the username or email is taken', async () => {
    fakeApi({ 'POST /signup': { status: 400, body: { message: 'Invalid credentials' } } });
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/signup' });
    await user.type(await screen.findByRole('textbox', { name: 'Username' }), 'mira');
    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'mira@example.com');
    await user.type(screen.getByLabelText('Password'), 'qwerty1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That username or email is already taken.');
  });
});

describe('Forgot password', () => {
  it('confirms in the same words whether or not the address has an account', async () => {
    fakeApi({ 'POST /forgot-password': [{ status: 400, body: { message: 'Invalid credentials' } }] });
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/forgot-password' });
    await user.type(await screen.findByRole('textbox', { name: 'Email' }), 'nobody@example.com');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('If an account uses this address, we’ve sent it a link');
  });
});

describe('Reset password', () => {
  it('asks for a new link when the token is missing', async () => {
    renderRoutes(routes, { user: null, path: '/reset-password' });
    expect(await screen.findByText('This link is incomplete')).toBeInTheDocument();
  });

  it('changes the password with the token from the link', async () => {
    const fetchMock = fakeApi({ 'POST /reset-password/abc123': { body: { message: 'Password successfully updated.' } } });
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/reset-password?token=abc123' });
    await user.type(await screen.findByLabelText('New password'), 'newpass');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Password updated' })).toBeInTheDocument();
    expect(sentBody(fetchMock, 'POST /reset-password/abc123')).toEqual({ password: 'newpass', confirmPassword: 'newpass' });
  });

  it('says when the link has expired', async () => {
    fakeApi({ 'POST /reset-password/old': { status: 400, body: { message: 'Reset token has expired.' } } });
    const user = userEvent.setup();
    renderRoutes(routes, { user: null, path: '/reset-password?token=old' });
    await user.type(await screen.findByLabelText('New password'), 'newpass');
    await user.type(screen.getByLabelText('Confirm new password'), 'newpass');
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This link has expired or was already used.');
  });
});
