import { expect, test } from '@playwright/test';

test('the web app reaches the API', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('API connected');
});
