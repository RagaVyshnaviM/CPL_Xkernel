import { execSync } from 'node:child_process';
import { expect, test, type APIRequestContext } from '@playwright/test';
import pg from 'pg';

// Resets the rounds of the LOCAL database.
const password = 'cpl-local-test';

async function resetRounds() {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  await db.query('delete from extra_time');
  await db.query(
    `update rounds set status = 'pending', started_at = null, ends_at = null, remaining_ms = null, closed_at = null`,
  );
  await db.end();
}

async function organiser(request: APIRequestContext) {
  const login = await request.post('http://127.0.0.1:54321/auth/v1/token?grant_type=password', {
    headers: { apikey: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH' },
    data: { email: 'organiser@cpl.invalid', password },
  });
  const { access_token: token } = (await login.json()) as { access_token: string };
  return async (action: string) => {
    const res = await request.post(`/api/admin/rounds/round1/${action}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status()).toBe(200);
  };
}

test.beforeAll(() => void execSync('npm run accounts', { stdio: 'inherit' }));
test.beforeEach(resetRounds);
test.afterAll(resetRounds);

test('a member sees the round start, pause and resume without reloading', async ({ page, request }) => {
  await page.goto('/');
  await page.getByLabel('Login code').fill('t01-2');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  const clock = page.getByTestId('clock');
  await expect(clock).toHaveText('Round 1: pending, 35:00');

  const control = await organiser(request);
  await control('start');
  await expect(clock).toHaveText(/Round 1: running, 34:5\d/);
  await control('pause');
  await expect(clock).toContainText('paused');
  const frozen = await clock.textContent();
  await page.waitForTimeout(1500);
  await expect(clock).toHaveText(frozen!);
  await control('resume');
  await expect(clock).toContainText('running');
});
