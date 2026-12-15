import { expect, test } from '@playwright/test';
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd());

test('mobile project list, cost overview and inline editing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({width: 360, height: 800});
  const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const user = { id: '36f4d23f-e9df-45fb-b1d7-27aedcc8d6ef', email: 'contractor@example.invalid', aud: 'authenticated', role: 'authenticated' };
  const sessionKey = `sb-${api.hostname.split('.')[0]}-auth-token`;
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const payload = Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: user.role })).toString('base64url');
  const session = { user, expires_at: expires, expires_in: 3600, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`, refresh_token: 'fixture', token_type: 'bearer' };
  await page.addInitScript(({ sessionKey, session }) => {
    localStorage.setItem(sessionKey, JSON.stringify(session));
  }, {sessionKey, session});
  const project = {
    id: '213472ae-d625-4997-bf75-79cb505e4a26', owner_id: user.id,
    name: 'A long project name for the family home outside Harare', location: 'Harare',
    scope: 'entire_house', status: 'active', total_usd: 500, budget_target_usd: 1000, created_at: '2026-01-01', updated_at: '2026-01-02',
  };
  const stage = { id: 'foundation', project_id: project.id, boq_category: 'substructure', name: 'Foundation', status: 'in_progress', is_applicable: true, tasks: [] };
  const item = { id: 'brick', project_id: project.id, category: 'substructure', material_id: 'brick', material_name: 'Common brick', quantity: 1250000, unit: 'each', unit_price_usd: 0, actual_price_usd: null };
  let empty = true;
  const writes: unknown[] = [];
  await page.route(`${api.origin}/**`, route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const send = (json: unknown) => route.fulfill({ json });
    if (pathname.endsWith('/user')) return send(user);
    if (pathname.endsWith('/profiles')) return send({...user, tier:'pro'});
    if (pathname.endsWith('/site_access')) return send('owner');
    if (pathname.endsWith('/projects')) return send(empty ? [] : searchParams.has('id') ? project : [project]);
    if (pathname.endsWith('/project_stages')) return send([stage]);
    if (pathname.endsWith('/price_weekly')) return send([{material_key:'brick', avg_price_usd:0.085, last_scraped_at:'2026-01-05'}]);
    if (pathname.endsWith('/boq_items')) {
      if (route.request().method() === 'PATCH') {
        writes.push(route.request().postDataJSON());
        return send({...item, ...route.request().postDataJSON()});
      }
      return send([item]);
    }
    return send([]);
  });
  await page.goto('/projects');
  await expect(page.getByText('Start your first estimate')).toBeVisible();
  await page.locator('.projects-header').getByRole('button', {name: 'Start an estimate'}).click();
  await expect(page).toHaveURL(/estimate[?]from=projects/);
  empty = false;
  await page.goto('/projects');
  await expect(page.locator('.portfolio-strip')).toContainText('Total estimated');
  await page.goto('/projects/' + project.id + '?view=overview');
  await expect(page.getByText('Budget remaining', {exact:true}).first()).toBeVisible();
  await page.getByText('Compare market rates (USD)').click();
  await expect(page.getByText('Market rate updated 5 Jan 2026')).toBeVisible();
  await expect(page.getByText('Unpriced → $0.085')).toBeVisible();
  await page.goto('/projects/' + project.id + '?view=boq');
  const totals = page.locator('.stage-mobile-totals');
  await expect(totals).toBeVisible();
  const before = await totals.textContent();
  await page.locator('.stage-boq .expand-trigger').click();
  await expect(totals).toBeVisible();
  expect(await totals.textContent()).toBe(before);
  await page.locator('.stage-boq .expand-trigger').click();
  await page.locator('.compact-trigger:visible').first().click();
  await page.getByRole('button', { name: /Add a price/ }).click();
  const price = page.getByRole('spinbutton', { name: /Actual price/ });
  await price.fill('0.085');
  await expect(page.getByText('Line total · Unpriced → $106,250.00')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(page.getByText('Line total · Unpriced → $106,250.00')).toBeInViewport({ratio:1});
  await page.screenshot({path:test.info().outputPath('price-preview.png')});
  await price.press('Escape');
  const field = page.getByRole('button', {name:/Edit Actual quantity/});
  await field.click();
  const input = page.getByRole('spinbutton', {name:/Actual quantity/});
  await input.fill('1.5');
  await input.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(field).toContainText('1,250,000');
  expect(writes).toEqual([]);
  await field.click();
  await input.fill('1.5');
  await input.press('Enter');
  await expect(page.getByText('BOQ line saved').first()).toBeVisible();
  await expect.poll(() => writes).toEqual([expect.objectContaining({actual_quantity: 1.5})]);
});
