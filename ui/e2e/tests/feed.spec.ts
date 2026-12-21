import type { APIRequestContext } from '@playwright/test';
import { expect, test } from '../lib/fixtures';
import { PNG_DATA_URL, type TestUser } from '../lib/users';

// Notes are created through the API (port 5000); the feeds are read through the UI and the gateway.
// Public notes reach every user, and other tests write at the same time, so each test looks for its
// own text, never for a position or a count, and a test that writes many notes keeps them Private.

async function createPost(api: APIRequestContext, data: Record<string, string>, path = 'post'): Promise<string> {
  const response = await api.post(path, { data });
  expect(response.status(), await response.text()).toBe(201);
  return data.post;
}

const unique = (label: string) => `${label} ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const noteWith = (page: import('@playwright/test').Page, text: string) => page.getByRole('article').filter({ hasText: text });

test('Home shows a note with its author, feeling, privacy and counts', async ({ user, pageAs }) => {
  const text = await createPost(user.api, {
    post: unique('Rain on the window\nand a second line'),
    feelings: 'relaxed',
    privacy: 'Followers',
    bgColor: '#e4ecdf'
  });
  const page = await pageAs(user);
  await page.goto('/');
  const note = noteWith(page, text.split('\n')[1]);
  await expect(note).toBeVisible();
  await expect(note.getByRole('link', { name: user.user.username, exact: true })).toHaveAttribute('href', `/people/${user.user.username}`);
  await expect(note.getByText('feeling relaxed')).toBeVisible();
  await expect(note.getByText('Followers only')).toBeAttached();
  await expect(note.getByText('0 reactions')).toBeVisible();
  await expect(note.getByRole('link', { name: 'Just now' })).toHaveAttribute('href', /^\/notes\/[0-9a-f]{24}$/);
});

test('Photos shows image notes through the gateway, and the image opens full size', async ({ user, pageAs }) => {
  const text = await createPost(user.api, { post: unique('A photo note'), image: PNG_DATA_URL }, 'post/image/post');
  const page = await pageAs(user);
  await page.goto('/photos');
  const note = noteWith(page, text);
  const open = note.getByRole('button', { name: `Photo shared by ${user.user.username}, open full size` });
  await expect(open).toBeVisible();
  await expect(open.locator('img')).toHaveAttribute('src', /^http:\/\/localhost:8000\/media\/t\//);
  await open.click();
  const viewer = page.getByRole('dialog', { name: `Photo shared by ${user.user.username}` });
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(open).toBeFocused();
});

test('another user’s new note waits behind “Show new notes”; edits and deletes arrive live', async ({ user, newUser, pageAs }) => {
  const reader = await newUser();
  const page = await pageAs(reader);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  await expect(page.getByText('Loading notes')).toHaveCount(0);

  const text = unique('Written while you read');
  const response = await user.api.post('post', { data: { post: text } });
  expect(response.status()).toBe(201);
  const postId = await postIdOf(user, text);

  await expect(noteWith(page, text)).toHaveCount(0);
  await page.getByRole('button', { name: /^Show \d+ new notes?$/ }).click();
  await expect(noteWith(page, text)).toBeVisible();

  const edited = `${text}, edited`;
  expect((await user.api.put(`post/${postId}`, { data: { post: edited, privacy: 'Public' } })).status()).toBe(200);
  await expect(noteWith(page, edited)).toBeVisible();

  expect((await user.api.delete(`post/${postId}`)).status()).toBe(200);
  await expect(noteWith(page, edited)).toHaveCount(0);
});

test('a new user sees their own notes on top, and Load more continues the feed', async ({ user, pageAs }) => {
  // Private, so these 11 don't push other tests' notes off everyone's first page.
  for (let i = 1; i <= 11; i++) {
    await createPost(user.api, { post: unique(`Page note ${i}`), privacy: 'Private' });
  }
  const page = await pageAs(user);
  await page.goto('/');
  const notes = page.getByRole('list', { name: 'Home notes' }).getByRole('article');
  await expect(noteWith(page, 'Page note 11')).toBeVisible();
  // Not an exact count: another test's note deleted meanwhile leaves this page live.
  const loadMore = page.getByRole('button', { name: 'Load more notes' });
  await expect(loadMore).toBeVisible();
  const before = await notes.count();
  expect(before).toBeLessThanOrEqual(10);
  await loadMore.click();
  await expect.poll(() => notes.count()).toBeGreaterThan(before);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

/** The create endpoints answer without the post, so find it in its author's feed. */
async function postIdOf(user: TestUser, text: string): Promise<string> {
  const response = await user.api.get('post/all/1');
  const { posts } = (await response.json()) as { posts: { _id: string; post: string }[] };
  const post = posts.find((item) => item.post === text);
  expect(post, 'the new post is in the feed').toBeTruthy();
  return post!._id;
}
