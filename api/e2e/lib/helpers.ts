/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { ApiClient, expectStatus } from './client';
import { E2E_DIR, EVENTUALLY_TIMEOUT_MS, MAILPIT_AUTH, MAILPIT_URL } from './config';

/** A 1x1 PNG as a base64 data URL, the same image the .http files send. */
export const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** A 0.2 s, 16x16 H.264 MP4 (fixtures/tiny.mp4) as a base64 data URL: Openinary checks a video's content. */
export const MP4_DATA_URL = `data:video/mp4;base64,${fs.readFileSync(path.join(E2E_DIR, 'fixtures', 'tiny.mp4')).toString('base64')}`;

export const PASSWORD = 'qwerty1';

export interface TestUser {
  client: ApiClient;
  /** As sent at signup (lowercase); the API stores and returns it with a capital first letter. */
  login: string;
  password: string;
  email: string;
  /** The user's own view from signin: _id, uId, username, profilePicture, avatarColor, ... */
  user: any;
}

/** A username no earlier run has taken: 8 characters, the most the API accepts. */
export function uniqueUsername(): string {
  return `e${randomBytes(6)
    .toString('base64url')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
    .padEnd(7, '0')
    .slice(0, 7)}`;
}

/** Signs a fresh user up and in. Every test file makes its own users, so files run in any order. */
export async function createUser(): Promise<TestUser> {
  const login = uniqueUsername();
  const email = `${login}@example.com`;
  const client = new ApiClient(login);
  const signup = await client.post('/signup', {
    username: login,
    password: PASSWORD,
    email,
    avatarColor: '#9c27b0',
    avatarImage: PNG_DATA_URL
  });
  expectStatus(signup, 201);
  const signin = await client.post('/signin', { username: login, password: PASSWORD });
  expectStatus(signin, 200);
  return { client, login, password: PASSWORD, email, user: signin.body.user };
}

export async function signIn(user: TestUser, password: string = user.password): Promise<void> {
  expectStatus(await user.client.post('/signin', { username: user.login, password }), 200);
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retries `check` until it stops throwing: writes that go through a queue job (MongoDB, emails) show
 * up a moment after the request answers. Returns what `check` returned.
 */
export async function eventually<T>(check: () => Promise<T>, timeoutMs: number = EVENTUALLY_TIMEOUT_MS): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await sleep(300);
    }
  }
}

/** The newest post of `owner`, as `viewer` sees it (the create endpoints don't return the post). */
export async function userPosts(viewer: TestUser, owner: TestUser = viewer): Promise<any[]> {
  const response = await viewer.client.get(`/user/profile/posts/${owner.login}/${owner.user._id}/${owner.user.uId}`);
  expectStatus(response, 200);
  return response.body.posts;
}

export async function createPost(owner: TestUser, fields: Record<string, unknown> = {}): Promise<any> {
  const text = `e2e post ${randomBytes(4).toString('hex')}`;
  const response = await owner.client.post('/post', {
    post: text,
    bgColor: '#f44336',
    privacy: 'Public',
    gifUrl: '',
    profilePicture: owner.user.profilePicture,
    feelings: 'happy',
    ...fields
  });
  expectStatus(response, 201);
  return eventually(async () => {
    const post = (await userPosts(owner)).find((candidate) => candidate.post === (fields.post ?? text));
    if (!post) {
      throw new Error(`Post "${text}" not found`);
    }
    return post;
  });
}

interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

async function mailpit<T>(urlPath: string): Promise<T> {
  const response = await fetch(`${MAILPIT_URL}/api/v1${urlPath}`, {
    headers: { Authorization: `Basic ${Buffer.from(MAILPIT_AUTH).toString('base64')}` }
  });
  if (!response.ok) {
    throw new Error(`Mailpit ${urlPath}: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

/** Waits for the email with this subject sent to `to`, and returns it with its body. */
export async function waitForEmail(to: string, subject: string): Promise<MailpitMessage> {
  return eventually(async () => {
    const search = await mailpit<{ messages: { ID: string; Subject: string }[] }>(`/search?query=${encodeURIComponent(`to:${to}`)}`);
    const summary = search.messages.find((message) => message.Subject === subject);
    if (!summary) {
      throw new Error(`No "${subject}" email to ${to} in Mailpit (${MAILPIT_URL})`);
    }
    return mailpit<MailpitMessage>(`/message/${summary.ID}`);
  });
}
