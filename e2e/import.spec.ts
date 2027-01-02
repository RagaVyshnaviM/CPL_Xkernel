import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';

// Adds a team to the LOCAL database and removes it again.
const code = `E2E${Date.now() % 100000}`;
const csv = (rows: string) => ({ name: 'teams.csv', mimeType: 'text/csv', buffer: Buffer.from(`team_code,team_name,member_name,is_team_admin\n${rows}`) });

async function signIn(page: Page, loginCode: string, password: string) {
  await page.getByLabel('Login code').fill(loginCode);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.beforeAll(() => void execSync('npm run accounts', { stdio: 'inherit' }));
test.afterAll(async () => {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  await db.query('delete from auth.users where email like $1', [`${code.toLowerCase()}-%`]);
  await db.query('delete from teams where code = $1', [code]);
  await db.end();
});

test('an organiser imports a file, and a login from the slips works', async ({ page }) => {
  await page.goto('/');
  await signIn(page, 'organiser', 'cpl-local-test');
  await page.getByRole('button', { name: 'Teams' }).click();
  const chooser = page.getByLabel(/CSV file/);

  await chooser.setInputFiles(csv(`${code},Team ${code},,yes`));
  await expect(page.getByRole('alert')).toHaveText('Line 2: member_name is missing');

  const downloading = page.waitForEvent('download');
  await chooser.setInputFiles(csv(`${code},Team ${code},Asha,yes`));
  const slips = readFileSync(await (await downloading).path(), 'utf8');
  const [loginCode, password] = [...slips.matchAll(/<code>(.*?)<\/code>/g)].map((match) => match[1]!);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, loginCode!, password!);
  await expect(page.getByTestId('role')).toHaveText('Team Admin');
});
