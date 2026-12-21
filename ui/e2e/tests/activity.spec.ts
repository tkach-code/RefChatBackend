import { expect, test } from '../lib/fixtures';
import { createPost, postIdOf, unique } from '../lib/posts';

// Activity: what others do to the user's notes, and new followers, arriving live.

test('comments, reactions and follows arrive live; opening one marks it read, and one can be deleted', async ({
  user,
  newUser,
  pageAs
}) => {
  const text = await createPost(user.api, { post: unique('A note to talk about'), privacy: 'Public' });
  const postId = await postIdOf(user, text);
  const page = await pageAs(user);
  await page.goto('/activity');
  await expect(page.getByText('Nothing here yet.')).toBeVisible();

  const friend = await newUser();
  const said = unique('What a view');
  expect(
    (await friend.api.post('post/comment', { data: { postId, comment: said, profilePicture: friend.user.profilePicture } })).status()
  ).toBe(200);
  expect(
    (await friend.api.post('post/reaction', { data: { postId, type: 'love', profilePicture: friend.user.profilePicture } })).status()
  ).toBe(200);
  expect((await friend.api.put(`user/follow/${user.user._id}`)).status()).toBe(200);

  const name = friend.user.username;
  const notifications = page.getByRole('list', { name: 'Notifications' });
  await expect(notifications.getByRole('link', { name: `${name} commented on your note` })).toBeVisible();
  await expect(notifications.getByRole('link', { name: `${name} reacted to your note with Love` })).toBeVisible();
  await expect(notifications.getByRole('link', { name: `${name} started following you` })).toBeVisible();
  await expect(notifications.getByText(`“${said}”`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Activity (3 unread)' })).toBeVisible();

  // Opening it leads to the note and marks it read.
  await notifications.getByRole('link', { name: `${name} commented on your note` }).click();
  await expect(page).toHaveURL(new RegExp(`/notes/${postId}#comments$`));
  await expect(page.getByRole('list', { name: 'Comments' }).getByText(said)).toBeVisible();
  await page.goBack();
  const opened = notifications.getByRole('listitem').filter({ hasText: `${name} commented on your note` });
  await expect(opened).toBeVisible();
  await expect(opened.getByText('Unread')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Activity (2 unread)' })).toBeVisible();

  // Mark as read without opening, then delete.
  const followed = notifications.getByRole('listitem').filter({ hasText: `${name} started following you` });
  await followed.getByRole('button', { name: 'Mark as read' }).click();
  await expect(page.getByRole('link', { name: 'Activity (1 unread)' })).toBeVisible();
  await followed.getByRole('button', { name: 'Delete notification' }).click();
  await expect(notifications.getByRole('link', { name: `${name} started following you` })).toHaveCount(0);

  // Kept by the API: after a reload the deletion and read states stay.
  await expect
    .poll(async () => {
      await page.reload();
      await expect(notifications).toBeVisible();
      return [await notifications.getByRole('listitem').count(), await notifications.getByText('Unread').count()];
    })
    .toEqual([2, 1]);
});
