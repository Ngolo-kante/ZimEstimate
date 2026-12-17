import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { makeItem } from '@/lib/quick-projects/engine/types';
import { fetchSharedQuickEstimate } from '@/lib/quick-projects/fetchSharedEstimate';
import type { SharedQuickEstimate } from '@/lib/quick-projects/savedEstimate';
import SharedEstimatePage, { generateMetadata } from './page';

vi.mock('@/lib/quick-projects/fetchSharedEstimate', () => ({ fetchSharedQuickEstimate: vi.fn() }));
vi.mock('@/components/layout/MainLayout', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/quick-projects/SharedArrival', () => ({ default: () => null }));

const props = { params: Promise.resolve({ token: '3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b' }) };
const estimate: SharedQuickEstimate = {
  projectType: 'paving', answers: { project_name: 'Courtyard', phone: 'private-phone' },
  boqItems: [
    makeItem('a', 'Paving', 'Bricks', 1000, 'each', 0.045, { notes: 'private-note' }),
    makeItem('b', 'Transport', 'Delivery', 1, 'trip', 10.4, { optional: true }),
    makeItem('c', 'Other', 'Unpriced', 1, 'job', 0),
    makeItem('d', 'Other', 'Owned tools', 1, 'set', 5, { owned: true }),
    { ...makeItem('e', 'Other', 'Excluded tools', 1, 'set', 0), included: false },
  ],
  labor: { enabled: true, method: 'percentage', percentage: 10 },
  markupPct: 5, currency: 'USD', updatedAt: '2026-12-16',
};

async function render(share: SharedQuickEstimate | null) {
  vi.mocked(fetchSharedQuickEstimate).mockResolvedValue(share);
  return renderToStaticMarkup(await SharedEstimatePage(props));
}

describe('public saved estimate', () => {
  it('shows fractional rates and reconciles the priced subtotal with labour and markup', async () => {
    const html = await render(estimate);
    expect(html).toContain('1,000 each × $0.045');
    expect(html).toContain('$45.00');
    expect(html).toContain('Add from your quote · 1 item needs a price.');
    expect(html).toContain('1 job · Add from your quote');
    expect(html).toContain('Priced subtotal');
    for (const amount of ['$55.40', '$4.50', '$3.00', '$62.90']) expect(html).toContain(amount);
    expect(html).not.toMatch(/Owned tools|Excluded tools|private-|\$0\.00/);
    const metadata = await generateMetadata(props);
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.description).toContain('Priced materials: $55.40');
    expect(JSON.stringify(metadata)).not.toContain('private-');
  });

  it('preserves sub-cent lines when rounding them separately would inflate the subtotal', async () => {
    const html = await render({
      ...estimate,
      boqItems: ['a', 'b'].map(id => makeItem(id, 'Paving', 'Brick', 1, 'each', 0.045)),
      labor: { enabled: false, method: 'percentage' }, markupPct: 0,
    });
    expect(html.match(/>\$0\.045</g)).toHaveLength(2);
    expect(html).toContain('$0.09');
    expect(html).not.toContain('$0.05');
  });

  it('keeps a saved line total even if the rate and quantity give a different amount', async () => {
    const html = await render({
      ...estimate,
      boqItems: [{ ...makeItem('a', 'Paving', 'Tiles', 10, 'each', 1.2345), totalCostUsd: 12.25 }],
      labor: { enabled: false, method: 'percentage' }, markupPct: 0,
    });
    expect(html).toContain('$1.2345');
    expect(html).toContain('Saved line total');
    expect(html).toContain('$12.25');
    expect(html).not.toMatch(/12\.35|Priced subtotal|Add from your quote/);
  });

  it('shows empty and unpriced lists without advertising a zero total', async () => {
    const empty = await render({ ...estimate, boqItems: [] });
    expect(empty).toContain('No BOQ items yet.');
    const pending = await render({ ...estimate, boqItems: [estimate.boqItems[2]] });
    expect(pending).toContain('Add from your quote');
    expect(empty + pending).not.toContain('$0.00');
  });

  it('checks the link again and drops the preview when sharing stops', async () => {
    expect(await render(estimate)).toContain('Courtyard');
    const revoked = await render(null);
    expect(revoked).toContain('This estimate is not available');
    expect(revoked).not.toContain('Courtyard');
    const metadata = await generateMetadata(props);
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.openGraph).toBeUndefined();
  });
});
