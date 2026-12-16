import { expect, test } from '@playwright/test';
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd());

test.describe('BOQ Live Estimator', () => {
  // All BOQ tests wait for networkidle so the Suspense boundary resolves
  // and client-side Zustand store hydrates before assertions run.

  test('renders wizard shell and first step on load', async ({ page }) => {
    await page.goto('/boq/new?method=manual');
    await page.waitForLoadState('networkidle');

    await expect(page.getByText('BOQ MANUAL BUILDER')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: /What are we building/i })).toBeVisible();
    await expect(page.getByText(/Step 1 of/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Continue/i })).toBeVisible();
  });

  test('selecting project type allows advancing to step 2', async ({ page }) => {
    await page.goto('/boq/new?method=manual');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('BOQ MANUAL BUILDER')).toBeVisible({ timeout: 10000 });

    // Continue without selection stays on step 1
    await page.getByRole('button', { name: /Continue/i }).click();
    await expect(page.getByRole('heading', { name: /What are we building/i })).toBeVisible();

    // Select a project type then Continue advances to step 2
    await page.getByText('Full House / Full Build').click();
    await page.getByRole('button', { name: /Continue/i }).click();

    await expect(page.getByRole('heading', { name: /Project location/i })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/Step 2 of/i)).toBeVisible();
  });

  test('choosing Detailed Room Plan opens the floor plan editor directly', async ({ page }) => {
    await page.goto('/boq/new?method=manual');
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('BOQ MANUAL BUILDER')).toBeVisible({ timeout: 10000 });

    // Step 1: Select project type
    await page.getByText('Full House / Full Build').click();
    await page.getByRole('button', { name: /Continue/i }).click();

    // Step 2: Fill name and select location type
    await expect(page.getByPlaceholder(/Borrowdale Family Home/i)).toBeVisible({ timeout: 5000 });
    await page.getByPlaceholder(/Borrowdale Family Home/i).fill('Test House');
    // Location type buttons contain label + hint text — match by label prefix
    await page.locator('button', { hasText: /^Urban/ }).click();
    await page.getByRole('button', { name: /Continue/i }).click();

    // Step 3: Building Design. Choosing Detailed Room Plan is already the
    // decision to draw the plan, so the editor opens on that click — it used
    // to reveal a panel whose only content was a button that opened it.
    await expect(page.getByRole('heading', { name: /Floor plan/i })).toBeVisible({ timeout: 5000 });
    await page.locator('button', { hasText: /^Detailed Room Plan/ }).click();

    await expect(page.getByTestId('room-builder-modal')).toBeVisible();
    await page.getByRole('button', { name: /Close floor plan/i }).click();
    await expect(page.getByTestId('room-builder-modal')).toBeHidden();
  });

  test('renders correctly on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/boq/new?method=manual');
    await page.waitForLoadState('networkidle');

    await expect(page.getByText('BOQ MANUAL BUILDER')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: /What are we building/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Continue/i })).toBeVisible();
  });

  test('keeps pricing primary while exposing compact review tools', async ({ page }) => {
    await page.goto('/boq/new?template=tpl-3bed-standard&finish=standard');
    await page.waitForLoadState('networkidle');

    await expect(page.getByRole('heading', { name: 'Review your BOQ and pricing' }))
      .toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('table', { name: 'Substructure & Foundation Table' })).toBeVisible();
    await expect(page.getByText('Compliance checklist', { exact: true })).toBeVisible();
    await expect(page.getByText('Project documents', { exact: true })).toBeVisible();
    await expect(page.getByText('Grand Total Baseline', { exact: true })).toBeVisible();

    await page.getByText('Compliance checklist', { exact: true }).click();
    await expect(page.getByText('Pre-Construction Checklist')).toBeVisible();

    await page.getByText('Project documents', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Save your project to add documents' })).toBeVisible();
  });

  test('review workspace has no horizontal overflow on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/boq/new?template=tpl-3bed-standard&finish=standard');
    await page.waitForLoadState('networkidle');

    await expect(page.getByRole('heading', { name: 'Review your BOQ and pricing' }))
      .toBeVisible({ timeout: 10000 });
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
  });

  test('prices contingency on a phone and saves outstanding and entered quotes separately', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
    const user = { id: '36f4d23f-e9df-45fb-b1d7-27aedcc8d6ef', email: 'builder@example.invalid', aud: 'authenticated', role: 'authenticated' };
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const payload = Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: user.role })).toString('base64url');
    const session = { user, expires_at: expires, expires_in: 3600, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`, refresh_token: 'fixture', token_type: 'bearer' };
    await page.addInitScript(({ key, session }) => localStorage.setItem(key, JSON.stringify(session)), {
      key: `sb-${api.hostname.split('.')[0]}-auth-token`, session,
    });
    const project = { id: '213472ae-d625-4997-bf75-79cb505e4a26', name: 'Test house', owner_id: user.id };
    let saved: { material_id: string; unit_price_usd: number; notes: string }[] = [];
    await page.route(`${api.origin}/**`, (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/user')) return route.fulfill({ json: user });
      if (path.endsWith('/profiles')) return route.fulfill({ json: { ...user, tier: 'pro' } });
      if (path.endsWith('/projects') && request.method() === 'POST') return route.fulfill({ json: project });
      if (path.endsWith('/rpc/save_project_boq')) {
        saved = request.postDataJSON().p_items;
        return route.fulfill({ json: { project, items: saved } });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/boq/new?template=tpl-3bed-standard&finish=standard');
    const stage = page.locator('#milestone-panel-substructure');
    const add = stage.getByRole('button', { name: 'Add contingency' });
    const submit = stage.getByRole('button', { name: 'Add Line Item' });
    const quote = stage.getByRole('spinbutton', { name: 'Contingency quote in USD' });
    const rates = stage.getByRole('spinbutton', { name: /Unit price USD for Contingency allowance/ });
    const subtotal = stage.getByText(/^Subtotal: /);
    const grand = page.getByText('Grand Total Baseline', { exact: true }).locator('..').locator('p').last();
    const cents = (text: string) => Number(text.replace(/\D/g, ''));
    const material = stage.getByRole('spinbutton', { name: /^Unit price USD for (?!Contingency)/ }).first();
    await expect(material).toBeVisible();
    await expect(add).toBeVisible();
    await expect(page.locator('#milestone-panel-project_fees').getByText('Add contingency')).toHaveCount(0);
    await expect(page.getByText('AI Allowance')).toHaveCount(0);
    const initialStage = cents(await subtotal.innerText());
    const initialTotal = cents(await grand.innerText());
    const checkTotals = async (change: number) => {
      await expect.poll(async () => cents(await subtotal.innerText())).toBe(initialStage + change);
      await expect.poll(async () => cents(await grand.innerText())).toBe(initialTotal + change);
    };

    await add.click();
    await expect(quote).toHaveValue('');
    await quote.fill('98.76');
    await stage.getByRole('button', { name: 'Cancel' }).click();
    await expect(rates).toHaveCount(0);
    await checkTotals(0);
    await add.click();
    await expect(quote).toHaveValue('');
    await submit.click();
    await expect(rates).toHaveValue('');
    await expect(rates).toHaveAccessibleDescription('Add from your quote');
    await checkTotals(0);
    await rates.fill('0');
    await expect(rates).toHaveValue('0');
    await expect(rates).toHaveAccessibleDescription('');
    await rates.fill('23.45');
    await checkTotals(2345);
    await rates.clear();
    await checkTotals(0);
    await add.click();
    await quote.fill('23.45');
    await submit.click();
    await checkTotals(2345);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(rates).toHaveCount(2);
    await checkTotals(2345);

    await page.setViewportSize({ width: 360, height: 800 });
    await material.fill('2.75');
    await expect(material).toHaveValue('2.75');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(material).toHaveValue('2.75');
    await expect(rates.first()).toHaveValue('23.45');
    await expect(rates.last()).toHaveValue('');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();
    await expect.poll(() => saved.length).toBeGreaterThan(0);
    const allowances = saved.filter((item) => item.material_id.startsWith('contingency-'));
    expect(allowances).toHaveLength(2);
    expect(allowances).toEqual(expect.arrayContaining([
      expect.objectContaining({ quantity: 1, unit_price_usd: 23.45, unit_price_zwg: 703.5, notes: 'Your own figure.' }),
      expect.objectContaining({ quantity: 1, unit_price_usd: 0, unit_price_zwg: 0, notes: 'Add from your quote' }),
    ]));
    expect(JSON.stringify(allowances)).not.toMatch(/\bAI\b/i);
  });

  test('AI Vision reaches the shared review with editable BOQ fields', async ({ page }) => {
    await page.route('**/api/vision/analyze', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            rooms: [{
              id: 'room-1',
              name: 'Living Room',
              dimensions: { width: 5, length: 4 },
              area: 20,
              position: { x: 10, y: 10, width: 45, height: 40 },
              wallType: 'external',
              isEdited: false,
            }],
            walls: [
              { id: 'wall-1', startPoint: { x: 10, y: 10 }, endPoint: { x: 55, y: 10 }, length: 5, height: 2.7, thickness: 230, type: 'external' },
              { id: 'wall-2', startPoint: { x: 55, y: 10 }, endPoint: { x: 55, y: 50 }, length: 4, height: 2.7, thickness: 230, type: 'external' },
              { id: 'wall-3', startPoint: { x: 55, y: 50 }, endPoint: { x: 10, y: 50 }, length: 5, height: 2.7, thickness: 230, type: 'external' },
              { id: 'wall-4', startPoint: { x: 10, y: 50 }, endPoint: { x: 10, y: 10 }, length: 4, height: 2.7, thickness: 230, type: 'external' },
            ],
            totalArea: 20,
            doors: 1,
            windows: 2,
            confidence: 96,
            imageWidth: 1000,
            imageHeight: 800,
          },
        }),
      });
    });

    await page.goto('/ai/vision-takeoff');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'test-plan.png',
      mimeType: 'image/png',
      buffer: Buffer.from('mock floor plan'),
    });

    await expect(page.getByRole('heading', { name: 'Check the rooms' }))
      .toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'These rooms are right' }).click();
    await page.getByLabel('Project Name').fill('Vision Test House');
    await page.getByRole('button', { name: 'Continue to Configuration' }).click();
    await page.getByRole('button', { name: 'Generate BOQ' }).click();

    await expect(page.getByRole('heading', { name: 'Review your BOQ and pricing' }))
      .toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Compliance checklist', { exact: true })).toBeVisible();
    await expect(page.getByText('Project documents', { exact: true })).toBeVisible();

    const firstRow = page.locator('.boq-table tbody tr').first();
    await firstRow.locator('button.material-name').click();
    await firstRow.locator('input[type="text"]').fill('Edited material');
    await firstRow.getByRole('button', { name: 'Save material name' }).click();
    await expect(firstRow).toContainText('Edited material');

    await firstRow.locator('.col-qty .editable').click();
    await firstRow.locator('.col-qty input').fill('12');
    await firstRow.locator('.col-qty input').press('Enter');
    await expect(firstRow.locator('.col-qty')).toContainText('12');

    await firstRow.locator('.col-unit .editable').click();
    await firstRow.locator('.col-unit input').fill('bundle');
    await firstRow.getByRole('button', { name: 'Save unit' }).click();
    await expect(firstRow.locator('.col-unit')).toContainText('bundle');

    await firstRow.locator('.col-price .editable').click();
    await firstRow.locator('.col-price input').fill('9.50');
    await firstRow.locator('.col-price input').press('Enter');
    await expect(firstRow.locator('.col-price')).toContainText('9.50');
  });
});
