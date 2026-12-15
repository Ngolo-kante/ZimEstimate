import { expect, test } from '@playwright/test';
import { estimateStageReach } from '../src/lib/estimators/stageBudgetEstimator';

test.describe('Public launch surfaces', () => {
  test.beforeEach(({ page }) => {
    page.on('pageerror', error => {
      expect.soft(error.message, 'Unhandled browser error').not.toContain('Supabase is not configured');
    });
  });

  test('home page exposes primary launch navigation and trust links', async ({ page }) => {
    await page.goto('/home');
    await page.waitForLoadState('networkidle');

    await expect(
      page.getByRole('heading', { name: 'Know the cost before you lay a brick.' })
    ).toBeVisible({ timeout: 10000 });

    const hero = page.getByRole('region', { name: 'Know the cost before you lay a brick.' });
    await expect(hero.getByRole('link', { name: 'Start your BOQ', exact: true }))
      .toHaveAttribute('href', '/estimate');
    await expect(hero.getByRole('link', { name: 'Upload your plan', exact: true }))
      .toHaveAttribute('href', '/ai/vision-takeoff');
    await expect(hero.getByRole('link', { name: /Find a contractor/ }))
      .toHaveAttribute('href', '/contractors');
    await expect(page.getByRole('region', { name: 'Put the first reliable number on your project.' }).getByRole('link', { name: 'Register so homeowners can find you', exact: true }))
      .toHaveAttribute('href', '/contractor/register');
    const manualMethod = page
      .getByRole('link')
      .filter({ has: page.getByRole('heading', { name: 'Answer guided questions' }) });
    await manualMethod.hover();
    await expect.poll(() => manualMethod.evaluate((element) => getComputedStyle(element).transform))
      .not.toBe('none');

    const planMethod = page
      .getByRole('link')
      .filter({ has: page.getByRole('heading', { name: 'Upload a floor plan', exact: true }) });
    await expect(planMethod).toHaveAttribute('href', '/ai/vision-takeoff');
    const quoteMethod = page
      .getByRole('link')
      .filter({ has: page.getByRole('heading', { name: 'Scan an existing quote', exact: true }) });
    await expect(quoteMethod).toHaveAttribute('href', '/ai/boq-scanner');
    const methods = page.getByRole('region', { name: 'What are you starting with?' });
    const quickMethod = methods
      .getByRole('link')
      .filter({ has: page.getByRole('heading', { name: 'Estimate a smaller project', exact: true }) });
    await expect(quickMethod).toHaveAttribute('href', '/quick-projects');

    const budgetInput = page.getByRole('textbox', { name: /Your budget in US dollars/ });
    // The widget counts up to its starting figure on arrival, so the house and
    // stage bars are populated rather than showing the demo switched off.
    await expect(budgetInput).toHaveValue('15,000', { timeout: 20_000 });
    // The plan being costed has to be visible, not buried in the footnote.
    await expect(page.getByText('120m²', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '$40,000', exact: true }).click();
    await expect(budgetInput).toHaveValue('40,000');
    await expect(page.getByRole('link', { name: 'Customize' }))
      .toHaveAttribute('href', '/quick-budget?budget=40000&area=120');
    await budgetInput.fill('');
    await budgetInput.pressSequentially('25000');
    await expect(page.getByRole('link', { name: 'Customize' }))
      .toHaveAttribute('href', '/quick-budget?budget=25000&area=120');
    // Footer trust links
    await expect(page.getByRole('link', { name: 'Privacy Policy' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Terms' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Contact support' })).toBeVisible();

    await page.setViewportSize({ width: 320, height: 720 });
    await expect(page.getByRole('img', {
      name: 'Illustration of a house building up stage by stage as the budget increases',
    })).toBeVisible();
    const more = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'More' });
    await more.click();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    const mobileWidth = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(mobileWidth.content).toBeLessThanOrEqual(mobileWidth.viewport);
  });

  test('home budget widget uses labour-inclusive stage reach', async ({ page }) => {
    await page.goto('/home');
    const budgetInput = page.getByRole('textbox', { name: /Your budget in US dollars/ });
    // The widget starts its count-up once it is interactive; typing before that is lost.
    await expect(budgetInput).toHaveValue(/\d/, { timeout: 20_000 });
    await budgetInput.fill('');
    await budgetInput.pressSequentially('12000');
    const base = { budgetUsd: 12000, floorAreaM2: 120, locationType: 'urban' as const, wallHeightM: 3, cementTypes: ['cement_425' as const] };
    const withLabour = estimateStageReach({ ...base, includeLabor: true });
    const materialsOnly = estimateStageReach(base);
    const roofing = (estimate: typeof withLabour) => `${Math.round(estimate.rows.find((row) => row.id === 'roofing')!.coveragePercent)}%`;
    // At $12,000 labour is the difference between most of a roof and barely starting one.
    expect(roofing(withLabour)).not.toBe(roofing(materialsOnly));
    await expect(page.locator('.hero-preview').getByText('Roofing', { exact: true }).locator('..'))
      .toContainText(roofing(withLabour));
    await expect(page.locator('.hero-preview')).toContainText('Materials and labour, standard finish.');
  });

  test('house cost examples include the same labour allowance as the budget checker', async ({ page }) => {
    await page.goto('/cost-to-build-a-house-in-zimbabwe');
    const estimate = estimateStageReach({
      budgetUsd: 1,
      floorAreaM2: 80,
      locationType: 'urban',
      wallHeightM: 3,
      cementTypes: ['cement_425'],
      includeLabor: true,
    });
    const expectedTotal = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 0,
    }).format(Math.round(estimate.estimatedTotalUsd));
    await expect(page.getByRole('article').filter({ hasText: 'Compact home' }))
      .toContainText(`Indicative materials and labour${expectedTotal}`);
    await expect(page.getByText('Estimates include a planning allowance for labour.'))
      .toBeVisible();
  });

  test('estimate directory connects each need to the right service', async ({ page }) => {
    await page.goto('/estimate');
    await expect(page.getByRole('heading', { name: 'Start an estimate', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Full house estimate/ }))
      .toHaveAttribute('href', '/boq/new?method=manual&fresh=1&preset=full_house');
    await expect(page.getByRole('link', { name: /Estimate by stage/ }))
      .toHaveAttribute('href', '/boq/new?method=manual&fresh=1&preset=building_in_stages');
    await expect(page.getByRole('link', { name: /^Solar system Panels/ }))
      .toHaveAttribute('href', '/quick-projects/solar');
    await expect(page.getByRole('link', { name: /Read my floor plan/ }))
      .toHaveAttribute('href', '/ai/vision-takeoff');

    await page.setViewportSize({ width: 390, height: 844 });
    const widths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(widths.content).toBeLessThanOrEqual(widths.viewport);
  });

  test('service preset starts a fresh full-house wizard', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('zimestimate-boq-wizard', JSON.stringify({
        state: {
          currentStep: 5,
          maxStepReached: 5,
          projectDetails: { name: 'Previous draft' },
        },
        version: 1,
      }));
    });

    await page.goto('/boq/new?method=manual&fresh=1&preset=full_house');
    await expect(page.getByRole('heading', { name: 'What are we building?' })).toBeVisible();
    await page.waitForURL('/boq/new?method=manual&preset=full_house');
    await expect(page.getByRole('button', { name: /Full House \/ Full Build/ })).toHaveClass(/border-blue-500/);

    const savedStep = await page.evaluate(() => {
      const raw = localStorage.getItem('zimestimate-boq-wizard');
      return raw ? JSON.parse(raw).state.currentStep : null;
    });
    expect(savedStep).toBe(0);
  });

  test('home navigation keeps account and discovery menus usable', async ({ page }) => {
    await page.goto('/home');
    await page.waitForLoadState('networkidle');

    const exploreButton = page.getByRole('button', { name: 'Explore', exact: true });
    await exploreButton.click();
    await expect(page.getByRole('link', { name: /Market Insights/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Contractors/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(exploreButton).toHaveAttribute('aria-expanded', 'false');

    const accountButton = page.getByRole('button', { name: 'User menu' });
    await accountButton.click();
    await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create Account' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 390, height: 844 });
    await accountButton.click();
    const widths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(widths.content).toBeLessThanOrEqual(widths.viewport);
  });

  test('public marketplace and supplier directory load without auth', async ({ page }) => {
    await page.goto('/marketplace');
    await expect(page.getByRole('heading', { name: /marketplace/i }).first()).toBeVisible();

    await page.goto('/marketplace/suppliers');
    // Heading is "Supplier Directory" (singular)
    await expect(page.getByRole('heading', { name: /supplier/i }).first()).toBeVisible();
  });

  test('contractor directory and registration are usable without auth', async ({ page }) => {
    await page.goto('/contractors');
    await expect(page.getByRole('heading', { name: 'Find the right trade for your next build.' }))
      .toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Search directory' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'List your business' }))
      .toHaveAttribute('href', '/contractor/register');

    await page.goto('/contractor/register');
    await expect(page.getByRole('heading', { name: 'Build for clients with better numbers.' }))
      .toBeVisible();

    const trade = page.getByRole('checkbox', { name: 'General contractor', exact: true });
    const area = page.getByRole('checkbox', { name: 'Harare', exact: true });
    const listing = page.getByRole('checkbox', { name: /List me in the public contractor directory/ });
    await trade.check();
    await area.check();
    await listing.check();
    await expect(trade).toBeChecked();
    await expect(area).toBeChecked();
    await expect(listing).toBeChecked();
  });

  test('privacy, terms, and support pages render', async ({ page }) => {
    for (const route of ['/privacy', '/terms', '/support']) {
      await page.goto(route);
      await expect(page.getByRole('heading').first()).toBeVisible();
    }
  });

  test('AI Vision keeps its focused upload workflow', async ({ page }) => {
    await page.goto('/ai/vision-takeoff');
    await page.waitForLoadState('networkidle');

    await expect(page.getByText('Estimate from your plan')).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: 'Upload your floor plan' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Estimate steps' })).toContainText(
      'Your estimate'
    );
    await expect(page.getByRole('link', { name: 'Use manual builder' }))
      .toHaveAttribute('href', '/boq/new?method=manual');
  });

  test('quick projects presents the most requested jobs first', async ({ page }) => {
    await page.goto('/quick-projects');
    await page.waitForLoadState('networkidle');

    await expect(page.getByRole('heading', { name: 'Quick Projects' })).toBeVisible();
    const projectLinks = page.locator('a[href^="/quick-projects/"]');
    await expect(projectLinks).toHaveCount(6);
    await expect(projectLinks.nth(0)).toContainText('Solar System');
    await expect(projectLinks.nth(1)).toContainText('Water Tank');
    await expect(projectLinks.nth(2)).toContainText('Borehole Drilling');
    await expect(page.getByRole('link', { name: /Open Manual BOQ Builder/ }))
      .toHaveAttribute('href', '/boq/new?method=manual');

    await page.setViewportSize({ width: 390, height: 844 });
    const widths = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(widths.content).toBeLessThanOrEqual(widths.viewport);
  });
});
