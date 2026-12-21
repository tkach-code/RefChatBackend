import { expect, type APIRequestContext, type Page } from '@playwright/test';
import type { TestUser } from './users';

/** A text no other test writes, so a test can find its own note in a shared feed. */
export const unique = (label: string) => `${label} ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Creates a post through the API (port 5000); returns its text. */
export async function createPost(api: APIRequestContext, data: Record<string, string>, path = 'post'): Promise<string> {
  const response = await api.post(path, { data });
  expect(response.status(), await response.text()).toBe(201);
  return data.post;
}

/** The create endpoints answer without the post, so find it in its author's feed. */
export async function postIdOf(user: TestUser, text: string): Promise<string> {
  const response = await user.api.get('post/all/1');
  const { posts } = (await response.json()) as { posts: { _id: string; post: string }[] };
  const post = posts.find((item) => item.post === text);
  expect(post, 'the new post is in the feed').toBeTruthy();
  return post!._id;
}

/** The note (article) whose text includes `text`. */
export const noteWith = (page: Page, text: string) => page.getByRole('article').filter({ hasText: text });
