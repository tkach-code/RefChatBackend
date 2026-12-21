import { API_PREFIX, GATEWAY_URL } from '../lib/config';
import { expect, test } from '../lib/fixtures';

// Checks the test setup itself: the web app loads, and a session created by the fixtures works for the
// web app's requests to the gateway (another port, same site: the cookie goes with them).
test.describe('smoke', () => {
  test('the web app loads', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('RefChat');
    await expect(page.getByRole('heading', { level: 1, name: 'RefChat' })).toBeVisible();
  });

  test('a test user is signed in for requests from the web app to the gateway', async ({ user, userPage }) => {
    await userPage.goto('/');
    const response = await userPage.evaluate(async (url) => {
      const reply = await fetch(url, { credentials: 'include' });
      return { status: reply.status, body: await reply.json() };
    }, `${GATEWAY_URL}${API_PREFIX}/currentuser`);
    expect(response.status).toBe(200);
    expect(response.body.isUser).toBe(true);
    expect(response.body.user._id).toBe(user.user._id);
  });

  test("pages opened for users take the project's device", async ({ page, userPage }) => {
    expect(userPage.viewportSize()).toEqual(page.viewportSize());
  });

  test('the default page is signed out', async ({ page }) => {
    await page.goto('/');
    const status = await page.evaluate(
      async (url) => (await fetch(url, { credentials: 'include' })).status,
      `${GATEWAY_URL}${API_PREFIX}/currentuser`
    );
    expect(status).toBe(401);
  });
});
