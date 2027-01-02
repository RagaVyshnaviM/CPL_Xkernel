import { execSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { sql } from './db.ts';

// The audit log cannot be edited, so the organiser made here stays, disabled.
const code = `e2e-${Date.now() % 1_000_000}`;

async function signIn(page: Page, loginCode: string, password: string) {
  await page.getByLabel('Login code', { exact: true }).fill(loginCode);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.beforeAll(() => void execSync('npm run accounts', { stdio: 'inherit' }));
test.afterAll(() => sql(`update users set disabled_at = now() where login_code = '${code}'`));

test('a Super Admin creates and disables an organiser, and the log shows it', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'superadmin', 'cpl-local-test');
  await page.getByRole('button', { name: 'Organisers' }).click();
  await page.getByLabel('New login code').fill(code);
  await page.getByLabel('Name').fill(`Person ${code}`);
  await page.getByRole('button', { name: 'Create organiser' }).click();
  await expect(page.getByTestId('password')).toHaveText(/^[a-z2-9]{8}$/);

  page.once('dialog', (dialog) => void dialog.accept());
  const row = page.getByRole('listitem').filter({ hasText: code });
  await row.getByRole('button', { name: 'Disable' }).click();
  await expect(row).toContainText('Disabled');

  await page.getByRole('button', { name: 'Audit log' }).click();
  const entry = page.getByRole('row').filter({ hasText: `Person ${code}` });
  await expect(entry.filter({ hasText: 'organiser.create' })).toContainText('Test Super Admin');
  await expect(entry.filter({ hasText: 'organiser.disable' })).toBeVisible();
});

test('an organiser has no Organisers screen', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'organiser', 'cpl-local-test');
  await expect(page.getByRole('button', { name: 'Audit log' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Organisers' })).toHaveCount(0);
});
