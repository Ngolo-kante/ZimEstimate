import { describe, expect, it } from 'vitest';
import { makeItem } from '@/lib/quick-projects/engine/types';
import { sharedQuickQuote, summariseSavedEstimate, type SharedQuickEstimate } from '@/lib/quick-projects/savedEstimate';
import { projectShareSummary, quickShareSummary } from './shareSummary';

const item = (category: string, total_usd: number | null, quantity = 1, unit_price_usd = 0) => ({ category, total_usd, quantity, unit_price_usd });

describe('the summary sent with a shared project', () => {
  it('totals the BOQ and breaks it down by stage, in build order', () => {
    const text = projectShareSummary({ name: 'Hararegg', location: 'Urban - Harare' }, [
      item('roofing', 1500), item('substructure', 4200.4), item('substructure', 800), item('superstructure', 6000),
    ]);
    expect(text).toContain('Hararegg — Urban - Harare');
    expect(text).toContain('Estimated cost: $12,500.40 (4 BOQ items)');
    expect(text).toContain('Foundations: $5,000.40');
    expect(text.indexOf('Foundations')).toBeLessThan(text.indexOf('Walls: $6,000'));
    expect(text.indexOf('Walls')).toBeLessThan(text.indexOf('Roofing: $1,500'));
  });

  it('keeps trade labour in the priced stage and calls out the missing quote', () => {
    const project = { name: 'Roof', location: null, user_id: 'private-owner' };
    const text = projectShareSummary(project, [
      item('roofing', 100, 2, 70), item('labor_roofing', 25.4), item('services', 0),
    ]);
    expect(text).toContain('Priced subtotal: $125.40');
    expect(text).toContain('1 missing quote');
    expect(text).toContain('• Roofing: $125.40');
    expect(text).toContain('Plumbing & electrical: Add from your quote');
    expect(text).not.toMatch(/labor|labour|Estimated cost|private-owner/i);
  });

  it('does not claim a zero cost when every line needs a quote', () => {
    const text = projectShareSummary({ name: 'A', location: null }, [item('services', null), item('roofing', 0)]);
    expect(text).toContain('No items priced yet.');
    expect(text).toContain('2 missing quotes');
    expect(text).not.toMatch(/\$|Estimated cost|Priced subtotal/);
  });

  it('respects a stored zero and does not ask for a quote for zero quantity', () => {
    const text = projectShareSummary({ name: 'A', location: null }, [
      item('roofing', 0, 1, 50), item('roofing', null, 0), item('labor', 12.35),
    ]);
    expect(text).toContain('Estimated cost: $12.35');
    expect(text).toContain('Labour: $12.35');
    expect(text).not.toContain('missing');
  });

  it('works out a line from quantity and price when its total is missing', () => {
    expect(projectShareSummary({ name: 'A', location: null }, [item('substructure', null, 10, 12.5)])).toContain('Estimated cost: $125 (1 BOQ item)');
  });

  it('skips the breakdown for a single stage and says when there is nothing yet', () => {
    expect(projectShareSummary({ name: 'A', location: null }, [item('roofing', 100)])).not.toContain('•');
    expect(projectShareSummary({ name: 'A', location: null }, [])).toContain('No BOQ items yet.');
  });
});

describe('quick estimate shares', () => {
  const project = { name: 'Pump', location: null };
  const estimate: SharedQuickEstimate = {
    projectType: 'borehole',
    answers: { project_name: project.name, phone: 'private-phone' },
    boqItems: [
      makeItem('a', 'pump_and_controls', 'Pump', 1, 'each', 100),
      makeItem('b', 'Site Work', 'Delivery', 1, 'trip', 20.4, { optional: true }),
      { ...makeItem('c', 'Owned', 'Tank', 1, 'each', 500), owned: true },
      { ...makeItem('d', 'Excluded', 'Pipe', 1, 'm', 0), included: false },
    ],
    labor: { enabled: true, method: 'percentage', percentage: 10 },
    markupPct: 5, currency: 'USD', updatedAt: '2026-12-16',
  };

  it('keeps categories, adds labour on required items and marks up the included quote once', () => {
    const text = quickShareSummary(project, sharedQuickQuote(estimate));
    expect(text).toContain('Estimated cost: $136.92');
    expect(text).toContain('pump_and_controls: $100');
    expect(text).toContain('Site Work: $20.40');
    expect(text).toContain('Labour: $10');
    expect(text).toContain('Contractor markup: $6.52');
    expect(text).not.toMatch(/Owned|Excluded|missing|private-phone/);
    const preview = summariseSavedEstimate(estimate);
    expect(preview.lines).toEqual(['Materials: $120.40', '2 items · priced for Zimbabwe']);
    expect(preview.description).toContain('Materials: $120.40');
    expect(JSON.stringify(preview)).not.toMatch(/136.92|private-phone/);
  });

  it('uses the stored price, counts only included missing quotes and preserves daily labour', () => {
    const partial = {
      ...estimate,
      labor: { enabled: true, method: 'daily_rate' as const, dailyRateUsd: 25.4, days: 2, workerCount: 2 },
      boqItems: [
        { ...estimate.boqItems[0], totalCostUsd: 99.4 },
        makeItem('e', 'Service', 'Service', 1, 'job', 0),
      ],
    };
    const text = quickShareSummary(project, sharedQuickQuote(partial));
    expect(text).toContain('Priced subtotal: $211.05');
    expect(text).toContain('Labour: $101.60');
    expect(text).toContain('1 missing quote');
    expect(summariseSavedEstimate(partial).lines).toEqual(['Priced materials: $99.40', 'Add from your quote · 1 item']);
  });

  it('shows fractional cents when rounding the parts separately would add a cent', () => {
    const quote = sharedQuickQuote({ ...estimate, boqItems: [makeItem('a', 'Parts', 'Tap', 1, 'each', 3.25)] });
    const text = quickShareSummary(project, quote);
    expect(text).toContain('Labour: $0.325');
    expect(text).toContain('Contractor markup: $0.17875');
    expect(text).toContain('Estimated cost: $3.75');
  });

  it('distinguishes empty, entirely unpriced and explicitly free installation', () => {
    const empty = { ...estimate, boqItems: [] };
    expect(quickShareSummary(project, sharedQuickQuote(empty))).toContain('No BOQ items yet.');
    const pending = { ...estimate, boqItems: [makeItem('sol_install', 'Labor', 'Installation', 1, 'job', 0)] };
    expect(quickShareSummary(project, sharedQuickQuote(pending))).toContain('No items priced yet.');
    expect(summariseSavedEstimate(pending).lines[0]).toBe('No items priced yet.');
    const free = { ...pending, answers: { install_quote_usd: 0 } };
    expect(summariseSavedEstimate(free).lines[0]).toBe('Priced items: $0');
    expect(quickShareSummary(project, sharedQuickQuote(free))).toContain('Estimated cost: $0 ');
  });
});
