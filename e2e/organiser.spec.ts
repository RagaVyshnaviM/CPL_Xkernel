import { execSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { resetRounds, sql } from './db.ts';

// Resets the rounds and one setting of the LOCAL database.
const reset = async () => {
  await resetRounds();
  await sql('update competition_settings set buckets_per_team = null');
};

test.beforeAll(() => void execSync('npm run accounts', { stdio: 'inherit' }));
test.beforeEach(async ({ page }) => {
  await reset();
  await page.goto('/');
  await page.getByLabel('Login code').fill('organiser');
  await page.getByLabel('Password').fill('cpl-local-test');
  await page.getByRole('button', { name: 'Sign in' }).click();
});
test.afterAll(() => reset());

test('an organiser starts, pauses, resumes, gives extra time and closes a round', async ({ page }) => {
  const clock = page.getByTestId('clock');
  await page.getByRole('button', { name: 'Start Round 1' }).click();
  await expect(clock).toContainText('Round 1: running');
  await expect(page.getByText('✗ Blocked: Round 1 must be closed first')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Auction' })).toBeDisabled();

  await page.getByRole('button', { name: 'Pause Round 1' }).click();
  await expect(clock).toContainText('paused');
  await page.getByRole('button', { name: 'Resume Round 1' }).click();
  await expect(clock).toContainText('running');

  await page.getByLabel('Extra time for').selectOption({ label: 'T01 · T01 member 2' });
  await page.getByLabel('Total minutes').fill('5');
  await page.getByRole('button', { name: 'Give extra time' }).click();
  await expect(page.getByText('T01 · T01 member 2: 5 min extra')).toBeVisible();

  // Saying no to the question closes nothing.
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Close Round 1' }).click();
  await expect(clock).toContainText('running');

  await sql(`delete from extra_time`, `update rounds set ends_at = now() - interval '10 seconds' where code = 'round1'`);
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Close Round 1' }).click();
  await expect(page.getByRole('button', { name: 'Start Auction' })).toBeVisible();
});

test('settings show what is undecided, save changes and lock', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click();
  const buckets = page.getByLabel('Buckets per team (X)');
  const row = page.locator('div', { has: buckets }).last();
  await expect(row.getByText('Undecided')).toBeVisible();
  await buckets.fill('2');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(row.getByText('Undecided')).toBeHidden();

  await sql(`update rounds set status = 'closed', closed_at = now() where code = 'betting'`);
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(buckets).toBeDisabled();
  await expect(buckets).toHaveValue('2');
});
