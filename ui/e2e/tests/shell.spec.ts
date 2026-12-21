import { GATEWAY_URL } from '../lib/config';
import { expect, test } from '../lib/fixtures';

// The signed-in shell (design.md, section 4): navigation for each layout, account menu, live connection,
// and the way a signed-out visitor is sent to sign in.
test.describe('app shell', () => {
  test('a signed-out visitor is sent to sign in, and keeps where they were going', async ({ page }) => {
    await page.goto('/people?tab=all');
    await expect(page).toHaveURL(/\/login\?next=%2Fpeople%3Ftab%3Dall$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('the signed-in user sees their account, loaded through the gateway', async ({ user, userPage }) => {
    await userPage.goto('/');
    await expect(userPage.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(userPage.getByRole('button', { name: `${user.user.username}, account menu` })).toBeVisible();
    await expect(userPage).toHaveTitle('Home · RefChat');
  });

  test('the live connection goes through the gateway', async ({ userPage }) => {
    const socket = userPage.waitForEvent('websocket', (ws) => ws.url().startsWith(`${GATEWAY_URL.replace(/^http/, 'ws')}/socket.io/`));
    await userPage.goto('/');
    await socket;
    await expect(userPage.getByText('Reconnecting')).toHaveCount(0);
  });

  test('navigation fits the screen: the index on wide screens, the bottom bar on phones', async ({ userPage, isMobile }) => {
    await userPage.goto('/');
    const index = userPage.getByRole('navigation', { name: 'Index' });
    const bottom = userPage.getByRole('navigation', { name: 'Main' });
    if (isMobile) {
      await expect(bottom).toBeVisible();
      await expect(index).toBeHidden();
      await bottom.getByRole('link', { name: 'Chat' }).click();
      await expect(bottom.getByRole('link', { name: 'Chat' })).toHaveAttribute('aria-current', 'page');
    } else {
      await expect(index).toBeVisible();
      await expect(bottom).toBeHidden();
      await index.getByRole('link', { name: 'Photos' }).click();
      await expect(index.getByRole('link', { name: 'Photos' })).toHaveAttribute('aria-current', 'page');
    }
    await expect(userPage.getByRole('heading', { level: 1 })).toHaveText(isMobile ? 'Chat' : 'Photos');
  });

  test('no page scrolls sideways', async ({ userPage }) => {
    for (const path of ['/', '/people', '/settings', '/nowhere']) {
      await userPage.goto(path);
      await expect(userPage.getByRole('heading', { level: 1 })).toBeVisible();
      const overflow = await userPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} is wider than the screen`).toBeLessThanOrEqual(0);
    }
  });

  test('the account menu opens with the keyboard and leads to Settings', async ({ userPage }) => {
    await userPage.goto('/');
    const trigger = userPage.getByRole('button', { name: /account menu/ });
    await trigger.focus();
    await userPage.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await userPage.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await userPage.getByRole('link', { name: 'Settings' }).click();
    await expect(userPage).toHaveURL(/\/settings$/);
    await expect(userPage.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  test('an unknown address shows Page not found inside the shell', async ({ userPage }) => {
    await userPage.goto('/no/such/page');
    await expect(userPage.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  });
});
