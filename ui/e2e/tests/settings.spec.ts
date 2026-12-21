import { request } from '@playwright/test';
import { API_PREFIX, API_URL } from '../lib/config';
import { expect, test } from '../lib/fixtures';
import { PASSWORD, PNG_DATA_URL } from '../lib/users';

// Settings: what others see of the user, pictures, password, notifications and blocked people.

const png = { name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from(PNG_DATA_URL.split(',')[1], 'base64') };

test('profile info and links are saved and shown on the profile', async ({ user, pageAs }) => {
  const page = await pageAs(user);
  await page.goto('/settings');
  const profile = page.getByRole('region', { name: 'Profile' });
  await profile.getByRole('textbox', { name: /^Work/ }).fill('Atlas Co');
  await profile.getByRole('textbox', { name: /^Location/ }).fill('Lisbon');
  await profile.getByRole('button', { name: 'Save profile' }).click();
  await expect(profile.getByText('Your profile is saved.')).toBeVisible();

  const social = page.getByRole('region', { name: 'Social links' });
  await social.getByRole('textbox', { name: 'Instagram' }).fill('https://instagram.com/refchat');
  await social.getByRole('button', { name: 'Save links' }).click();
  await expect(social.getByText('Your links are saved.')).toBeVisible();

  await page.goto(`/people/${user.login}`);
  await expect(page.getByText('Works at Atlas Co')).toBeVisible();
  await expect(page.getByText('Lives in Lisbon')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Elsewhere' }).getByRole('link', { name: 'Instagram' })).toHaveAttribute(
    'href',
    'https://instagram.com/refchat'
  );

  // Kept by the API.
  await page.goto('/settings');
  await expect(page.getByRole('region', { name: 'Profile' }).getByRole('textbox', { name: /^Work/ })).toHaveValue('Atlas Co');
});

test('a new avatar and cover are uploaded through the gateway, and the cover can be removed', async ({ user, pageAs }) => {
  const page = await pageAs(user);
  await page.goto('/settings');
  const pictures = page.getByRole('region', { name: 'Avatar and cover' });
  // Decorative (no role): the picture in the account button.
  const accountAvatar = page.getByRole('button', { name: `${user.user.username}, account menu` }).locator('img');
  const before = await accountAvatar.getAttribute('src');

  await pictures.getByLabel('Choose a new avatar').setInputFiles(png);
  await expect(pictures.getByRole('img', { name: 'Your new avatar' })).toBeVisible();
  await pictures.getByRole('button', { name: 'Save avatar' }).click();
  await expect(pictures.getByText('Your avatar is saved.')).toBeVisible();
  await expect(accountAvatar).not.toHaveAttribute('src', before ?? '');

  await pictures.getByLabel('Choose a new cover').setInputFiles(png);
  await pictures.getByRole('button', { name: 'Save cover' }).click();
  await expect(pictures.getByText('Your cover is saved.')).toBeVisible();
  await expect(pictures.getByRole('img', { name: 'Your cover image' })).toBeVisible();

  // The API saves the image record in a queue job, and finds the cover there to remove it.
  await expect(async () => {
    await pictures.getByRole('button', { name: 'Remove cover' }).click();
    await expect(pictures.getByText('Your cover is removed.')).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(pictures.getByText('No cover image.')).toBeVisible();
});

test('the password is changed, and the new one signs in', async ({ user, pageAs }) => {
  const page = await pageAs(user);
  await page.goto('/settings');
  const password = page.getByRole('region', { name: 'Password' });
  await password.getByLabel('Current password').fill('nope1');
  await password.getByLabel('New password', { exact: true }).fill('newpw1');
  await password.getByLabel('New password again').fill('newpw1');
  await password.getByRole('button', { name: 'Change password' }).click();
  await expect(password.getByText('That isn’t your current password.')).toBeVisible();

  await password.getByLabel('Current password').fill(PASSWORD);
  await password.getByRole('button', { name: 'Change password' }).click();
  await expect(password.getByText(/Your password is changed/)).toBeVisible();

  // Checked on the API directly: the gateway allows few sign-ins a minute.
  const api = await request.newContext({ baseURL: `${API_URL}${API_PREFIX}/` });
  expect((await api.post('signin', { data: { username: user.login, password: PASSWORD } })).status()).toBe(400);
  expect((await api.post('signin', { data: { username: user.login, password: 'newpw1' } })).status()).toBe(200);
  await api.dispose();
});

test('a notification switch is kept, and blocked people can be unblocked', async ({ user, newUser, pageAs }) => {
  const other = await newUser();
  expect((await user.api.put(`user/block/${other.user._id}`)).status()).toBe(200);
  const page = await pageAs(user);
  await page.goto('/settings');

  const notifications = page.getByRole('region', { name: 'Notifications' });
  await notifications.getByRole('switch', { name: 'Comments' }).click();
  await expect(notifications.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(notifications.getByRole('switch', { name: 'Comments' })).not.toBeChecked();
  await expect(notifications.getByRole('switch', { name: 'Reactions' })).toBeChecked();

  const blocked = page.getByRole('list', { name: 'Blocked people' });
  await expect(blocked.getByText(other.user.username)).toBeVisible();
  await blocked.getByRole('button', { name: `Unblock ${other.user.username}` }).click();
  await expect(page.getByText('You haven’t blocked anyone.')).toBeVisible();
  await page.goto(`/people/${other.login}`);
  await expect(page.getByRole('heading', { level: 1, name: other.user.username })).toBeVisible();
});
