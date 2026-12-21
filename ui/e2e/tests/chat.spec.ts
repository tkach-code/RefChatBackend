import type { Page } from '@playwright/test';
import { sendMessage } from '../lib/chat';
import { expect, test } from '../lib/fixtures';
import { unique } from '../lib/posts';
import { PNG_DATA_URL } from '../lib/users';

// Chat between two people, each in their own browser: live messages, read state, photos, reactions,
// deletion and blocks.

const conversationLog = (page: Page, username: string) => page.getByRole('log', { name: `Messages with ${username}` });
const messageWith = (page: Page, username: string, text: string) =>
  conversationLog(page, username).getByRole('listitem').filter({ hasText: text });

test('two people write to each other live, and the writer sees when it was read', async ({ user, newUser, pageAs }) => {
  const reader = await newUser();
  const readerPage = await pageAs(reader);
  await readerPage.goto('/');
  await expect(readerPage.getByRole('heading', { level: 1 })).toBeVisible();

  const page = await pageAs(user);
  await page.goto(`/people/${reader.login}`);
  await page.getByRole('link', { name: 'Message', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${reader.login}$`, 'i'));
  await expect(page.getByText(`No messages yet. Say hello to ${reader.user.username}.`)).toBeVisible();
  const hello = unique('Hello there');
  await page.getByRole('textbox', { name: `Message ${reader.user.username}` }).fill(hello);
  await page.getByRole('textbox', { name: `Message ${reader.user.username}` }).press('Enter');
  await expect(messageWith(page, reader.user.username, hello)).toBeVisible();

  // The reader is told on any page, then opens the conversation from the list.
  await readerPage.getByRole('link', { name: 'Chat (1 unread)' }).click();
  const conversation = readerPage
    .getByRole('navigation', { name: 'Conversations' })
    .getByRole('link', { name: new RegExp(`^${user.user.username}`) });
  await expect(conversation).toHaveAccessibleName(/unread$/);
  await conversation.click();
  await expect(messageWith(readerPage, user.user.username, hello)).toBeVisible();
  await expect(readerPage.getByRole('link', { name: /unread/ })).toHaveCount(0);

  // Read, live on the writer's screen.
  await expect(messageWith(page, reader.user.username, hello).getByText('Read', { exact: true })).toBeVisible();

  const reply = unique('Hi back');
  await readerPage.getByRole('textbox', { name: `Message ${user.user.username}` }).fill(reply);
  await readerPage.getByRole('button', { name: 'Send' }).click();
  await expect(messageWith(page, reader.user.username, reply)).toBeVisible();
});

test('a photo, a reaction and a deletion reach the other person live', async ({ user, newUser, pageAs }) => {
  const friend = await newUser();
  const text = unique('Look at this');
  await sendMessage(user, friend, text);
  const friendPage = await pageAs(friend);
  await friendPage.goto(`/chat/${user.login}`);
  await expect(messageWith(friendPage, user.user.username, text)).toBeVisible();

  const page = await pageAs(user);
  await page.goto(`/chat/${friend.login}`);
  await page.getByLabel('Add a photo').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    buffer: Buffer.from(PNG_DATA_URL.split(',')[1], 'base64')
  });
  await expect(page.getByRole('img', { name: 'The photo to send' })).toBeVisible();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(
    conversationLog(friendPage, user.user.username).getByRole('img', { name: `Photo from ${user.user.username}, open full size` })
  ).toBeVisible();

  // The friend reacts to the text; the writer sees it.
  const theirCopy = messageWith(friendPage, user.user.username, text);
  await theirCopy.getByRole('button', { name: 'React' }).click();
  await theirCopy.getByRole('button', { name: 'Love' }).click();
  await expect(messageWith(page, friend.user.username, text).getByText(`Love from ${friend.user.username}`)).toBeVisible();

  // The writer deletes it for everyone, after a confirmation.
  const mine = messageWith(page, friend.user.username, text);
  await mine.getByRole('button', { name: 'Message actions' }).click();
  await mine.getByRole('button', { name: 'Delete for everyone' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this message for everyone?' })
    .getByRole('button', { name: 'Delete for everyone' })
    .click();
  await expect(conversationLog(page, friend.user.username).getByText('Message deleted')).toBeVisible();
  await expect(conversationLog(friendPage, user.user.username).getByText(text)).toHaveCount(0);
  await expect(conversationLog(friendPage, user.user.username).getByText('Message deleted')).toBeVisible();
});

test('across a block, chat says only that you can’t message the person', async ({ user, newUser, pageAs }) => {
  const other = await newUser();
  await sendMessage(other, user, unique('Before the block'));
  expect((await user.api.put(`user/block/${other.user._id}`)).status()).toBe(200);

  const page = await pageAs(user);
  await page.goto('/chat');
  await expect(page.getByText('No conversations yet.')).toBeVisible();

  const theirs = await pageAs(other);
  await theirs.goto(`/chat/${user.login}`);
  await expect(theirs.getByText('You can’t message this person')).toBeVisible();
  await expect(theirs.getByRole('textbox', { name: `Message ${user.user.username}` })).toHaveCount(0);
});
