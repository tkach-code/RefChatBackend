import { test as base, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { createUser, type TestUser } from './users';

export { expect } from '@playwright/test';

interface Fixtures {
  /** A fresh signed-in user, created for this test. */
  user: TestUser;
  /** The web app signed in as `user`, in a browser context of its own. The default `page` is signed out. */
  userPage: Page;
  /** Creates more fresh users, for tests with several people. */
  newUser: () => Promise<TestUser>;
  /** Opens the web app as a user in a browser context of its own (another person in the same test). */
  pageAs: (user: TestUser) => Promise<Page>;
}

// The device settings of the project (desktop or mobile), for the contexts pageAs opens.
const CONTEXT_KEYS = ['baseURL', 'viewport', 'isMobile', 'hasTouch', 'userAgent', 'deviceScaleFactor', 'locale', 'timezoneId'] as const;

// Every test makes its own users, so tests run in parallel and in any order without sharing state.
export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  newUser: async ({}, use) => {
    const users: TestUser[] = [];
    await use(async () => {
      const user = await createUser();
      users.push(user);
      return user;
    });
    await Promise.all(users.map((user) => user.api.dispose()));
  },

  user: async ({ newUser }, use) => {
    await use(await newUser());
  },

  pageAs: async ({ browser }, use, testInfo) => {
    const projectUse = testInfo.project.use as Record<string, unknown>;
    const device = Object.fromEntries(CONTEXT_KEYS.filter((key) => projectUse[key] !== undefined).map((key) => [key, projectUse[key]]));
    const contexts: BrowserContext[] = [];
    await use(async (user: TestUser) => {
      const context = await browser.newContext({ ...(device as BrowserContextOptions), storageState: user.storageState });
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },

  userPage: async ({ pageAs, user }, use) => {
    await use(await pageAs(user));
  }
});
