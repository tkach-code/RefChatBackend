import { expect, test } from '../lib/fixtures';
import { createPost, noteWith, postIdOf, unique } from '../lib/posts';
import { PNG_DATA_URL } from '../lib/users';

// Writing, editing and deleting notes through the UI, and two users discussing one live.

const png = { name: 'square.png', mimeType: 'image/png', buffer: Buffer.from(PNG_DATA_URL.split(',')[1], 'base64') };

test('write a note on Home with a feeling, paper and audience: it goes straight to the top', async ({ userPage }) => {
  const text = unique('Fresh bread on the sill');
  await userPage.goto('/');
  await userPage.getByRole('textbox', { name: 'What’s on your mind?' }).fill(text);
  await userPage.getByRole('radio', { name: 'grateful' }).check();
  await userPage.getByRole('radio', { name: 'Sand' }).check();
  await userPage.getByRole('radio', { name: 'Followers' }).check();
  await userPage.getByRole('button', { name: 'Publish' }).click();
  await expect(userPage.getByRole('status').filter({ hasText: 'Your note is published.' })).toBeVisible();
  await expect(userPage.getByRole('textbox', { name: 'What’s on your mind?' })).toHaveValue('');

  const note = noteWith(userPage, text);
  await expect(note).toBeVisible();
  await expect(note.getByText('feeling grateful')).toBeVisible();
  await expect(note.getByText('Followers only')).toBeAttached();
});

test('write a note with a photo, then edit it and delete it', async ({ userPage }) => {
  const text = unique('Window view');
  await userPage.goto('/notes/new');
  await userPage.getByRole('textbox', { name: 'What’s on your mind?' }).fill(text);
  await userPage.getByLabel('Add a photo or video').setInputFiles(png);
  await expect(userPage.getByRole('img', { name: 'The photo you chose' })).toBeVisible();
  await userPage.getByRole('button', { name: 'Publish' }).click();
  await expect(userPage).toHaveURL(/\/$/);

  const note = noteWith(userPage, text);
  await expect(note.getByRole('button', { name: /^Photo shared by .*, open full size$/ }).locator('img')).toHaveAttribute(
    'src',
    /\/media\/t\//
  );

  // Edit: from the note's page, keeping the photo.
  await note.getByRole('link', { name: 'Just now' }).click();
  await expect(userPage).toHaveURL(/\/notes\/[0-9a-f]{24}$/);
  await userPage.getByRole('button', { name: 'Note actions' }).click();
  await userPage.getByRole('link', { name: 'Edit' }).click();
  await expect(userPage.getByRole('heading', { level: 1, name: 'Edit note' })).toBeVisible();
  await expect(userPage.getByText('The note keeps its photo.')).toBeVisible();
  const edited = `${text} at dusk`;
  await userPage.getByRole('textbox', { name: 'Note' }).fill(edited);
  await userPage.getByRole('button', { name: 'Save changes' }).click();
  await expect(userPage.getByRole('heading', { level: 1, name: 'Note' })).toBeVisible();
  const page = noteWith(userPage, edited);
  await expect(page).toBeVisible();
  await expect(page.getByRole('button', { name: /^Photo shared by/ })).toBeVisible();

  // Delete, after confirming.
  await userPage.getByRole('button', { name: 'Note actions' }).click();
  await userPage.getByRole('button', { name: 'Delete' }).click();
  await userPage.getByRole('dialog', { name: 'Delete this note?' }).getByRole('button', { name: 'Delete note' }).click();
  await expect(userPage).toHaveURL(/\/$/);
  await expect(noteWith(userPage, edited)).toHaveCount(0);
});

test('leaving a half-written note asks first', async ({ userPage }) => {
  await userPage.goto('/notes/new');
  await userPage.getByRole('textbox', { name: 'What’s on your mind?' }).fill('Half a thought');
  await userPage
    .getByRole('navigation', { name: /Index|Main/ })
    .getByRole('link', { name: 'Home' })
    .click();
  const dialog = userPage.getByRole('dialog', { name: 'Leave without publishing?' });
  await dialog.getByRole('button', { name: 'Keep writing' }).click();
  await expect(userPage).toHaveURL(/\/notes\/new$/);
  await expect(userPage.getByRole('textbox', { name: 'What’s on your mind?' })).toHaveValue('Half a thought');
});

test('two people discuss a note: comments and reactions arrive live', async ({ user, newUser, pageAs }) => {
  const reader = await newUser();
  const text = await createPost(user.api, { post: unique('What are you reading?') });
  const postId = await postIdOf(user, text);

  const author = await pageAs(user);
  await author.goto(`/notes/${postId}`);
  await expect(author.getByText('No comments yet.')).toBeVisible();

  const guest = await pageAs(reader);
  await guest.goto(`/notes/${postId}`);
  await guest.getByRole('textbox', { name: 'Add a comment' }).fill('A book about rivers.');
  await guest.getByRole('button', { name: 'Comment' }).click();
  await expect(guest.getByRole('list', { name: 'Comments' })).toContainText('A book about rivers.');

  // The author sees it without reloading, with the count and who commented.
  await expect(author.getByRole('list', { name: 'Comments' })).toContainText('A book about rivers.');
  await expect(author.getByRole('article').getByText('1 comment')).toBeVisible();
  await expect(author.getByText(`Commented by ${reader.user.username}`)).toBeVisible();

  // The guest reacts with Love from More reactions; the author sees the count and who it was.
  await guest.getByRole('button', { name: 'More reactions' }).click();
  await guest.getByRole('group', { name: 'Reactions' }).getByRole('button', { name: 'Love' }).click();
  await expect(guest.getByRole('button', { name: 'Love', pressed: true })).toBeVisible();
  await author.getByRole('button', { name: '1 reaction' }).click();
  const list = author.getByRole('dialog', { name: 'Reactions' }).getByRole('list', { name: 'People who reacted' });
  await expect(list).toContainText(reader.user.username);
  await expect(list).toContainText('Love');
  await author.keyboard.press('Escape');

  // Taking it back reaches the author too.
  await guest.getByRole('button', { name: 'Love', pressed: true }).click();
  await expect(guest.getByRole('button', { name: 'Like', pressed: false })).toBeVisible();
  await expect(author.getByText('0 reactions')).toBeVisible();
});
