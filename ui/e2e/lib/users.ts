import { randomBytes } from 'node:crypto';
import { request, type APIRequestContext, type BrowserContextOptions } from '@playwright/test';
import { API_PREFIX, API_URL } from './config';

/** A 1x1 PNG as a base64 data URL: the avatar image of test users. */
export const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export const PASSWORD = 'qwerty1';

/** The user as the API returns it to its owner (signin): the fields the tests use. */
export interface ApiUser {
  _id: string;
  uId: string;
  username: string;
  email: string;
  avatarColor: string;
  profilePicture: string;
}

export interface TestUser {
  /** As typed at sign-in (lowercase); the API shows it with a capital first letter (`user.username`). */
  login: string;
  password: string;
  email: string;
  user: ApiUser;
  /** The signed-in session (the API's cookies), for browser.newContext({ storageState }). */
  storageState: NonNullable<BrowserContextOptions['storageState']>;
  /** Requests to the API as this user, for test data the UI doesn't need to create. Disposed by the fixtures. */
  api: APIRequestContext;
}

/** A username no earlier run has taken: 8 characters, the most the API accepts. */
export function uniqueUsername(): string {
  const random = randomBytes(8)
    .toString('base64url')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  return `e${random.padEnd(7, '0').slice(0, 7)}`;
}

async function expectOk(response: { ok(): boolean; status(): number; text(): Promise<string> }, what: string): Promise<void> {
  if (!response.ok()) {
    throw new Error(`${what}: HTTP ${response.status()} ${await response.text()}`);
  }
}

/** Signs a fresh user up and in through the API (not the gateway: no rate limit there). */
export async function createUser(): Promise<TestUser> {
  const login = uniqueUsername();
  const email = `${login}@example.com`;
  const api = await request.newContext({ baseURL: `${API_URL}${API_PREFIX}/`, storageState: undefined });
  await expectOk(
    await api.post('signup', {
      data: { username: login, password: PASSWORD, email, avatarColor: '#a43d32', avatarImage: PNG_DATA_URL }
    }),
    `Sign up ${login}`
  );
  const signin = await api.post('signin', { data: { username: login, password: PASSWORD } });
  await expectOk(signin, `Sign in ${login}`);
  const { user } = (await signin.json()) as { user: ApiUser };
  return { login, password: PASSWORD, email, user, storageState: await api.storageState(), api };
}
