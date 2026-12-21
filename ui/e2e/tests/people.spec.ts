import type { Page } from '@playwright/test';
import { expect, test } from '../lib/fixtures';
import { createPost, noteWith, postIdOf, unique } from '../lib/posts';
import { PNG_DATA_URL } from '../lib/users';

// Profiles, search, following, presence and blocking, with two users.

test('find someone by name, follow them, appear among their followers, then unfollow', async ({ user, newUser, pageAs }) => {
  const other = await newUser();
  const page = await pageAs(user);
  await page.goto('/search');
  await page.getByRole('searchbox', { name: 'Find people by username' }).fill(other.login);
  await page.getByRole('main').getByRole('button', { name: 'Search' }).click();
  await page.getByRole('main').getByRole('link', { name: other.user.username, exact: true }).click();

  await expect(page.getByRole('heading', { level: 1, name: other.user.username })).toBeVisible();
  await page.getByRole('button', { name: `Follow ${other.user.username}` }).click();
  await expect(page.getByRole('button', { name: `Following ${other.user.username}` })).toBeVisible();
  await expect(page.getByRole('link', { name: '1 follower' })).toBeVisible();

  await page.getByRole('navigation', { name: 'Profile sections' }).getByRole('link', { name: 'Followers' }).click();
  await expect(
    page.getByRole('list', { name: `Followers of ${other.user.username}` }).getByRole('link', { name: user.user.username })
  ).toBeVisible();

  await page.getByRole('button', { name: `Following ${other.user.username}` }).click();
  await expect(page.getByRole('button', { name: `Follow ${other.user.username}` })).toBeVisible();
  await expect(page.getByRole('link', { name: '0 followers' })).toBeVisible();
});

test('a profile updates live: a new follower is counted, and presence shows', async ({ user, newUser, pageAs }) => {
  const fan = await newUser();
  const page = await pageAs(user);
  await page.goto(`/people/${user.login}`);
  await expect(page.getByRole('link', { name: '0 followers' })).toBeVisible();
  await expect(page.getByText('This is you')).toBeVisible();

  // The fan follows through the API; the profile owner sees the count change without reloading.
  expect((await fan.api.put(`user/follow/${user.user._id}`)).status()).toBe(200);
  await expect(page.getByRole('link', { name: '1 follower' })).toBeVisible();

  // The owner looks at the fan, who comes online by opening the app.
  await page.goto(`/people/${fan.login}`);
  await expect(page.getByText('Offline')).toBeVisible();
  const fanPage = await pageAs(fan);
  await fanPage.goto('/');
  await expect(page.getByText('Online', { exact: true })).toBeVisible();
  await fanPage.close();
  await expect(page.getByText('Offline')).toBeVisible();
});

test('your own profile shows your notes and photos', async ({ user, pageAs }) => {
  const text = await createPost(user.api, { post: unique('Photo from the ridge'), image: PNG_DATA_URL }, 'post/image/post');
  const postId = await postIdOf(user, text);
  const page = await pageAs(user);
  await page.goto('/');
  await page.getByRole('button', { name: `${user.user.username}, account menu` }).click();
  await page.getByRole('banner').getByRole('link', { name: 'Profile' }).click();
  await expect(page.getByRole('link', { name: 'Edit profile' })).toBeVisible();
  await expect(noteWith(page, text)).toBeVisible();

  await page.getByRole('navigation', { name: 'Profile sections' }).getByRole('link', { name: 'Photos' }).click();
  await page.getByRole('button', { name: `Photo 1 by ${user.user.username}, open full size` }).click();
  const viewer = page.getByRole('dialog', { name: `Photo by ${user.user.username}` });
  await expect(viewer.getByRole('img', { name: `Photo shared by ${user.user.username}` })).toBeVisible();
  await expect(viewer.getByRole('link', { name: 'Open the note' })).toHaveAttribute('href', `/notes/${postId}`);
});

test('removing a photo from your Photos: it leaves the tab, live for others too, and its note keeps it', async ({
  user,
  newUser,
  pageAs
}) => {
  const text = await createPost(user.api, { post: unique('Photo to remove'), image: PNG_DATA_URL }, 'post/image/post');
  const postId = await postIdOf(user, text);
  const name = user.user.username;
  const photosOf = (page: Page) => page.getByRole('list', { name: `Photos by ${name}` }).getByRole('button');

  // Someone else has the Photos tab open.
  const friend = await newUser();
  const watcher = await pageAs(friend);
  await watcher.goto(`/people/${user.login}/photos`);
  await expect(photosOf(watcher).first()).toBeVisible();
  const before = await photosOf(watcher).count();

  const page = await pageAs(user);
  await page.goto(`/people/${user.login}/photos`);
  await expect(photosOf(page)).toHaveCount(before);
  // The note's photo: the one whose viewer links to the note.
  for (let index = 1; ; index++) {
    await page.getByRole('button', { name: `Photo ${index} by ${name}, open full size` }).click();
    const viewer = page.getByRole('dialog', { name: `Photo by ${name}` });
    if (await viewer.getByRole('link', { name: 'Open the note' }).isVisible()) {
      break;
    }
    await viewer.getByRole('button', { name: 'Close' }).click();
  }
  await page.getByRole('button', { name: 'Remove from Photos' }).click();
  const confirm = page.getByRole('dialog', { name: 'Remove this photo from your Photos?' });
  await expect(confirm.getByText('The note it is in keeps it.')).toBeVisible();
  await confirm.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(photosOf(page)).toHaveCount(before - 1);
  await expect(photosOf(watcher)).toHaveCount(before - 1);

  // The API removes the record in a queue job; the note still shows its photo.
  await page.reload();
  await expect(photosOf(page)).toHaveCount(before - 1);
  await page.goto(`/notes/${postId}`);
  const photo = noteWith(page, text)
    .getByRole('button', { name: `Photo shared by ${name}, open full size` })
    .locator('img');
  await expect(photo).toBeVisible();
  // The file itself loads: Openinary kept it for the note.
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
});

test('blocking hides the two people from each other', async ({ user, newUser, pageAs }) => {
  const other = await newUser();
  const text = await createPost(other.api, { post: unique('Before the block') });
  const page = await pageAs(user);
  await page.goto('/');
  await expect(noteWith(page, text)).toBeVisible();

  await page.goto(`/people/${other.login}`);
  await page.getByRole('button', { name: `More actions for ${other.user.username}` }).click();
  await page.getByRole('button', { name: `Block ${other.user.username}` }).click();
  const dialog = page.getByRole('dialog', { name: `Block ${other.user.username}?` });
  await dialog.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page).toHaveURL(/\/people$/);
  await expect(page.getByRole('status').filter({ hasText: `You blocked ${other.user.username}.` })).toBeVisible();

  await page.goto(`/people/${other.login}`);
  await expect(page.getByText('This person isn’t available')).toBeVisible();
  await page.goto(`/search?q=${other.login}`);
  await expect(page.getByText(`No one matches “${other.login}”`)).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Home notes' })).toBeVisible();
  await expect(noteWith(page, text)).toHaveCount(0);

  // The blocked user can't see the blocker either.
  const theirs = await pageAs(other);
  await theirs.goto(`/people/${user.login}`);
  await expect(theirs.getByText('This person isn’t available')).toBeVisible();
});

test('the desktop rail lists people you follow who are online', async ({ user, newUser, pageAs, isMobile }) => {
  test.skip(isMobile, 'The rail shows on wide screens only');
  const friend = await newUser();
  expect((await user.api.put(`user/follow/${friend.user._id}`)).status()).toBe(200);
  const friendPage = await pageAs(friend);
  await friendPage.goto('/');
  const page = await pageAs(user);
  await page.goto('/');
  const online = page.getByRole('complementary', { name: 'People' }).getByRole('list', { name: 'Online now' });
  await expect(online.getByRole('link', { name: `${friend.user.username}, online` })).toBeVisible();
});
