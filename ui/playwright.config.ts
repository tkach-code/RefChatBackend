import { defineConfig, devices } from '@playwright/test';
import { UI_URL } from './e2e/lib/config';

// End-to-end tests of the web app in a real browser, against the running stack: the UI (E2E_UI_URL,
// default :3010), which talks to the backend through Kong (:8000). Start everything with `make up`, then
// `make ui-e2e-run`; `make ui-e2e` does both. See doc/14-ui-app.md.
export default defineConfig({
  testDir: './e2e/tests',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  timeout: 30_000,
  // Queue jobs (MongoDB writes, notifications) take a moment to show their effect.
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: UI_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    {
      // The mobile layout (bottom navigation): design.md checks 390px.
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    },
    {
      // WCAG's reflow width: the accessibility sweep alone, to catch sideways scrolling on small phones.
      name: 'narrow',
      testMatch: /accessibility\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }
    }
  ]
});
