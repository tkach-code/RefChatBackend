import { request } from '@playwright/test';
import { API_PREFIX, API_URL, UI_URL } from '../lib/config';
import { expect, test } from '../lib/fixtures';
import { linkIn, waitForEmail } from '../lib/mailpit';
import { uniqueUsername } from '../lib/users';

// Sign up, sign in, sign out and password recovery through the real forms, so through Kong's auth limit:
// 10 requests a minute and 60 an hour per IP. These tests send 5 of them, in the desktop project only;
// run the file at most about once a minute.
test.describe('accounts through the gateway', () => {
  test.skip(({ isMobile }) => isMobile, 'Kong’s auth rate limit: the desktop project covers these flows');

  test('sign up, sign out, then sign in again and land where you were going', async ({ page }) => {
    const login = uniqueUsername();
    const name = login[0].toUpperCase() + login.slice(1);
    await page.goto('/signup');
    await page.getByRole('textbox', { name: 'Username' }).fill(login);
    await page.getByRole('textbox', { name: 'Email' }).fill(`${login}@example.com`);
    await page.getByLabel('Password').fill('qwerty1');
    await page.getByRole('radio', { name: 'Teal' }).check();
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    const account = page.getByRole('button', { name: `${name}, account menu` });
    await expect(account).toBeVisible();
    // The drawn avatar was uploaded and comes back through the gateway's media route.
    await expect(account.locator('img')).toHaveAttribute('src', /\/media\/t\//);

    await account.click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/people');
    await expect(page).toHaveURL(/\/login\?next=%2Fpeople$/);
    await page.getByRole('textbox', { name: 'Username' }).fill(login);
    await page.getByLabel('Password').fill('qwerty1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeVisible();
  });

  test('a wrong password is refused with a plain message, keeping the username', async ({ page, user }) => {
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Username' }).fill(user.login);
    await page.getByLabel('Password').fill('wrong12');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('The username or password is incorrect.');
    await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue(user.login);
  });

  test('forgot password: the emailed link sets a new password', async ({ page, user }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await page.getByRole('textbox', { name: 'Email' }).fill(user.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'we’ve sent it a link' })).toBeVisible();

    // The API builds the link from its CLIENT_URL; open the same path on the UI under test.
    const link = new URL(linkIn(await waitForEmail(user.email, 'Reset your password'), '/reset-password'));
    expect(link.pathname).toBe('/reset-password');
    await page.goto(`${UI_URL}${link.pathname}${link.search}`);
    await page.getByLabel('New password', { exact: true }).fill('newpas1');
    await page.getByLabel('Confirm new password').fill('newpas1');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Password updated' })).toBeVisible();

    // The new password works (checked on the API directly, outside the gateway's limit).
    const api = await request.newContext({ baseURL: `${API_URL}${API_PREFIX}/` });
    const signin = await api.post('signin', { data: { username: user.login, password: 'newpas1' } });
    expect(signin.status()).toBe(200);
    await api.dispose();
  });
});

test.describe('account forms', () => {
  test('sign-up checks its fields before sending, and fits the screen', async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Enter a username.')).toBeVisible();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Username' })).toHaveAttribute('aria-invalid', 'true');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('a signed-in user who opens the sign-in page goes straight to their notebook', async ({ userPage }) => {
    await userPage.goto('/login');
    await expect(userPage).toHaveURL(/\/$/);
    await expect(userPage.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  });
});
