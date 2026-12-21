import { ApiClient, expectStatus } from '../lib/client';
import { PASSWORD, PNG_DATA_URL, eventually, uniqueUsername, waitForEmail } from '../lib/helpers';

// api/endpoints/02-auth.http: signup, current user, signout, signin, forgot and reset password.
describe('auth', () => {
  const login = uniqueUsername();
  const email = `${login}@example.com`;
  const newPassword = 'qwerty2';
  const client = new ApiClient(login);
  const signupBody = { username: login, password: PASSWORD, email, avatarColor: '#9c27b0', avatarImage: PNG_DATA_URL };
  let resetToken = '';

  it('POST /signup creates the user, uploads the avatar and starts a session', async () => {
    const response = await client.post('/signup', signupBody);
    expectStatus(response, 201);
    expect(response.body.message).toBe('User created successfully');
    expect(response.body.user.username).toBe(login.charAt(0).toUpperCase() + login.slice(1));
    expect(response.body.user.email).toBe(email);
    expect(response.body.user.profilePicture).toMatch(/\/t\/profile\/.+\.png$/);
    expect(response.body.token).toEqual(expect.any(String));
    expect(client.hasSession()).toBe(true);
  });

  it('POST /signup refuses a username or email that is taken', async () => {
    const response = await new ApiClient().post('/signup', signupBody);
    expectStatus(response, 400);
    expect(response.body.message).toBe('Invalid credentials');
  });

  it('POST /signup validates the body', async () => {
    const response = await new ApiClient().post('/signup', { ...signupBody, username: 'abc' });
    expectStatus(response, 400);
    expect(response.body.message).toBe('Invalid username');
  });

  it('GET /currentuser returns the signed-in user', async () => {
    const response = await client.get('/currentuser');
    expectStatus(response, 200);
    expect(response.body.isUser).toBe(true);
    expect(response.body.user.email).toBe(email);
    expect(response.body.token).toEqual(expect.any(String));
  });

  it('GET /signout ends the session', async () => {
    const response = await client.get('/signout');
    expectStatus(response, 200);
    expect(response.body.message).toBe('Logout successful');
    expect(client.hasSession()).toBe(false);
    expectStatus(await client.get('/currentuser'), 401);
  });

  it('POST /signin refuses a wrong password', async () => {
    const response = await new ApiClient().post('/signin', { username: login, password: 'wrong1' });
    expectStatus(response, 400);
    expect(response.body.message).toBe('Invalid credentials');
  });

  it('POST /signin starts a session', async () => {
    const response = await client.post('/signin', { username: login, password: PASSWORD });
    expectStatus(response, 200);
    expect(response.body.message).toBe('User login successfully');
    expect(response.body.user.email).toBe(email);
    expectStatus(await client.get('/currentuser'), 200);
  });

  it('POST /forgot-password refuses an unknown email', async () => {
    const response = await new ApiClient().post('/forgot-password', { email: `${uniqueUsername()}@example.com` });
    expectStatus(response, 400);
  });

  it('POST /forgot-password emails a reset link (Mailpit)', async () => {
    const response = await new ApiClient().post('/forgot-password', { email });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Password reset email sent.');

    const message = await waitForEmail(email, 'Reset your password');
    resetToken = /reset-password\?token=([0-9a-f]+)/.exec(`${message.HTML}${message.Text}`)?.[1] ?? '';
    expect(resetToken).toMatch(/^[0-9a-f]{40}$/);
  });

  it('POST /reset-password/:token refuses passwords that do not match', async () => {
    const response = await new ApiClient().post(`/reset-password/${resetToken}`, { password: newPassword, confirmPassword: 'other1' });
    expectStatus(response, 400);
  });

  it('POST /reset-password/:token sets the new password', async () => {
    const response = await new ApiClient().post(`/reset-password/${resetToken}`, { password: newPassword, confirmPassword: newPassword });
    expectStatus(response, 200);
    expect(response.body.message).toBe('Password successfully updated.');
    await eventually(() => waitForEmail(email, 'Password Reset Confirmation'));
  });

  it('POST /reset-password/:token refuses a token that was used', async () => {
    const response = await new ApiClient().post(`/reset-password/${resetToken}`, { password: newPassword, confirmPassword: newPassword });
    expectStatus(response, 400);
    expect(response.body.message).toBe('Reset token has expired.');
  });

  it('POST /signin takes the new password, not the old one', async () => {
    expectStatus(await new ApiClient().post('/signin', { username: login, password: PASSWORD }), 400);
    expectStatus(await new ApiClient().post('/signin', { username: login, password: newPassword }), 200);
  });
});
