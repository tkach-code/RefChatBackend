import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { sendMessage } from '../lib/chat';
import { expect, test } from '../lib/fixtures';
import { createPost, postIdOf, unique } from '../lib/posts';
import { PNG_DATA_URL } from '../lib/users';

// Every screen, with content in it, in every project (desktop, 390px mobile, and the 320px `narrow` project
// that runs only this file): no WCAG 2.2 A/AA violations that axe can find, and no sideways scrolling
// (design.md, section 8). axe finds only part of what
// matters (names, roles, contrast, structure); keyboard paths are covered by the feature tests.

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function checkScreen(page: Page, path: string, ready: (page: Page) => Promise<void>) {
  await page.goto(path);
  await ready(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const found = violations.map(({ id, help, nodes }) => `${id}: ${help}\n  ${nodes.map((node) => node.target.join(' ')).join('\n  ')}`);
  expect(found, `axe on ${path}`).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `sideways scrolling on ${path}`).toBeLessThanOrEqual(0);
}

const heading = (name: string | RegExp) => async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
};

test('the signed-out screens', async ({ page }) => {
  await checkScreen(page, '/login', heading('Sign in'));
  await checkScreen(page, '/signup', heading(/Create/));
  await checkScreen(page, '/forgot-password', heading(/password/i));
  await checkScreen(page, '/reset-password?token=not-a-real-token', heading(/password/i));
});

test('the signed-in screens, with content', async ({ user, newUser, pageAs }) => {
  test.setTimeout(90_000);
  const friend = await newUser();
  const text = unique('Accessible note');
  await createPost(user.api, {
    post: text,
    bgColor: '#ffffff',
    privacy: 'Public',
    gifUrl: '',
    profilePicture: user.user.profilePicture,
    feelings: ''
  });
  const postId = await postIdOf(user, text);
  await createPost(user.api, { post: unique('Accessible photo'), image: PNG_DATA_URL }, 'post/image/post');
  expect((await friend.api.put(`user/follow/${user.user._id}`)).status()).toBe(200);
  expect(
    (await friend.api.post('post/comment', { data: { postId, comment: 'Nice one', profilePicture: friend.user.profilePicture } })).status()
  ).toBe(200);
  await sendMessage(friend, user, 'Hello there');

  const page = await pageAs(user);
  const name = user.user.username;
  const note = async (page: Page) => {
    await expect(page.getByRole('article').filter({ hasText: text }).first()).toBeVisible();
  };

  await checkScreen(page, '/', note);
  await checkScreen(page, '/photos', heading('Photos'));
  await checkScreen(page, '/notes/new', heading(/note/i));
  await checkScreen(page, `/notes/${postId}`, async (page) => {
    await note(page);
    await expect(page.getByText('Nice one')).toBeVisible();
  });
  await checkScreen(page, `/notes/${postId}/edit`, heading(/note/i));
  await checkScreen(page, '/people', heading('People'));
  await checkScreen(page, `/people/${user.login}`, async (page) => {
    await heading(name)(page);
    await note(page);
  });
  await checkScreen(page, `/people/${user.login}/photos`, async (page) => {
    await expect(
      page
        .getByRole('list', { name: `Photos by ${name}` })
        .getByRole('button')
        .first()
    ).toBeVisible();
  });
  await checkScreen(page, `/people/${user.login}/followers`, async (page) => {
    await expect(page.getByRole('link', { name: friend.user.username }).first()).toBeVisible();
  });
  await checkScreen(page, `/search?q=${encodeURIComponent(friend.login)}`, async (page) => {
    await expect(page.getByRole('link', { name: friend.user.username }).first()).toBeVisible();
  });
  await checkScreen(page, '/chat', heading('Chat'));
  await checkScreen(page, `/chat/${friend.login}`, async (page) => {
    await expect(page.getByRole('log').getByText('Hello there')).toBeVisible();
  });
  await checkScreen(page, '/activity', async (page) => {
    await expect(page.getByRole('list', { name: 'Notifications' }).getByRole('listitem').first()).toBeVisible();
  });
  await checkScreen(page, '/settings', async (page) => {
    await heading('Settings')(page);
    await expect(page.getByText('You haven’t blocked anyone.')).toBeVisible();
  });
  await checkScreen(page, '/no-such-page', heading(/not found|isn’t here/i));
});

test('with reduced motion asked for, nothing moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  const button = page.getByRole('button', { name: 'Sign in' });
  await expect(button).toBeVisible();
  const durations = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return [...style.transitionDuration.split(','), ...style.animationDuration.split(',')].map((value) => parseFloat(value));
  });
  expect(Math.max(...durations)).toBeLessThan(0.001);
});

test('the reaction picker works with the keyboard alone', async ({ user, pageAs }) => {
  const text = unique('Keyboard note');
  await createPost(user.api, {
    post: text,
    bgColor: '#ffffff',
    privacy: 'Public',
    gifUrl: '',
    profilePicture: user.user.profilePicture,
    feelings: ''
  });
  const postId = await postIdOf(user, text);
  const page = await pageAs(user);
  await page.goto(`/notes/${postId}`);
  const note = page.getByRole('article').filter({ hasText: text }).first();
  const more = note.getByRole('button', { name: 'More reactions' });
  await more.focus();

  // Opens on Enter, closes on Escape with focus back on its button.
  await page.keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).toBeFocused();

  // Tab moves through the choices in order; Enter picks one, and focus comes back.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(note.getByRole('group', { name: 'Reactions' }).getByRole('button', { name: 'Like' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(more).toBeFocused();
  await expect(note.getByRole('button', { name: 'Love', pressed: true })).toBeVisible();
  await expect(note.getByRole('button', { name: /1 reaction/ })).toBeVisible();
});
