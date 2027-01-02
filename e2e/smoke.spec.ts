import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

// The password of the local test accounts; see api/src/auth/test-accounts.ts.
const password = 'cpl-local-test';

test.beforeAll(() => {
  execSync('npm run accounts', { stdio: 'inherit' });
});

for (const [code, role] of [
  ['organiser', 'Organiser'],
  ['t01-1', 'Team Admin'],
  ['t01-2', 'Member'],
] as const) {
  test(`${role} signs in and sees their role`, async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Login code').fill(code);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('role')).toHaveText(role);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Login code')).toBeVisible();
  });
}

test('a wrong password is explained', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Login code').fill('t01-2');
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong login code or password.');
});

test('the login page retries by itself when there are too many attempts', async ({ page }) => {
  let calls = 0;
  await page.route('**/auth/v1/token*', (route) =>
    ++calls === 1
      ? route.fulfill({ status: 429, json: { code: 'over_request_rate_limit', message: 'Too many requests' } })
      : route.continue(),
  );
  await page.goto('/');
  await page.getByLabel('Login code').fill('t01-2');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('status')).toContainText('Trying again');
  // The first retry waits up to 5 seconds, so allow longer than that.
  await expect(page.getByTestId('role')).toHaveText('Member', { timeout: 15_000 });
  expect(calls).toBe(2);
});
