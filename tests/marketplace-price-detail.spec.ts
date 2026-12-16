import { expect, test } from '@playwright/test';

// A slow price answer for the first product tapped must never show under the
// product tapped next (round 8 of docs/FIFTEEN_ROUNDS_PLAN.md).
test('price detail stays with the product that is open', async ({ page }) => {
  const weeks = (price: number) => [0, 1].map((i) => ({
    material_key: 'x', week_start: `2026-12-0${1 + i * 7}`, avg_price_usd: price, min_price_usd: price, max_price_usd: price,
  }));
  await page.route('**/rest/v1/price_weekly**', async (route) => {
    const url = route.request().url();
    if (url.includes('material_key=eq.brick-common')) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return route.fulfill({ json: weeks(999) });
    }
    return route.fulfill({ json: weeks(1) });
  });

  await page.goto('/marketplace');
  const cards = page.locator('.card.card-default');
  await expect(cards.first()).toBeVisible({ timeout: 15000 });
  await cards.filter({ hasText: 'Common Cement Brick' }).first().click();
  await expect(page.locator('.detail-title')).toHaveText('Common Cement Brick');
  await cards.filter({ hasText: 'Face Brick (Red)' }).first().click();
  await expect(page.locator('.detail-title')).toHaveText('Face Brick (Red)');
  await expect(page.locator('.live-price-card')).toBeVisible();
  const shown = await page.locator('.live-price-card').innerText();
  // Let the first product's slow answer arrive, then check nothing changed.
  await page.waitForTimeout(3000);
  await expect(page.locator('.detail-title')).toHaveText('Face Brick (Red)');
  expect(await page.locator('.live-price-card').innerText()).toBe(shown);
});
