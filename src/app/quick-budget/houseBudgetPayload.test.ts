import { describe, expect, it, vi } from 'vitest';
import { generateBOQFromBasics } from '@/lib/calculations';
import { estimateStageReach, typicalRoomCount, type StageReachInput } from '@/lib/estimators/stageBudgetEstimator';
import { filterProjects, formatScopeLabel } from '@/lib/projects/projectList';
import { projectMoney } from '@/lib/projects/budgetMath';
import { createProject } from '@/lib/services/projects';
import { houseBudgetPayload } from './QuickBudgetClient';

const insert = vi.hoisted(() => vi.fn((row: object) => ({
  select: () => ({ single: async () => ({ data: row, error: null }) }),
})));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
    from: () => ({ insert }),
  },
}));

const details = generateBOQFromBasics({
  floorArea: 120, roomCount: typicalRoomCount(120), wallHeight: 2.7, brickTypes: ['common'],
  cementTypes: ['cement_325'], includeLabor: true, scope: 'full_house',
});

function payload(stageStatus: StageReachInput['stageStatus'], budgetUsd = 1250.50) {
  const estimate = estimateStageReach({ budgetUsd, floorAreaM2: 120, includeLabor: true, stageStatus });
  return houseBudgetPayload(estimate, details);
}

describe('house budget save', () => {
  it('checks long scope labels and full totals in both generated PDFs', async () => {
    const { generateBOQPDF, getBOQDocumentBlob } = await import('@/lib/pdf-export');
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const { formatUsd } = await import('@/lib/format');
    for (const status of [{ roofing: 'built' }, { substructure: 'built', exterior: 'skip' }, {}] as const) {
      const { project, items, totals } = payload(status);
      const { project: saved } = await createProject({ name: 'House', ...project });
      const lines = items.map((item, index) => ({
        id: item.id, project_id: 'house', material_id: item.materialId, material_name: item.materialName,
        category: item.category, quantity: item.quantity, unit: item.unit, sort_order: index, notes: item.calculationNote,
        unit_price_usd: item.unitPriceUsd, unit_price_zwg: item.unitPriceZwg, total_usd: item.totalUsd, total_zwg: item.totalZwg,
        actual_quantity: null, actual_price_usd: null, is_purchased: false, purchased_date: null, created_at: '', updated_at: '',
      }));
      const scope = formatScopeLabel(project);
      const quick = getBOQDocumentBlob({
        config: { scope, includeLabor: true, brickType: 'common', cementType: 'cement_325' },
        totalArea: 120, items: lines, totals, projectName: 'House', source: 'Budget Estimator',
      });
      const reopened = generateBOQPDF({ ...saved!, total_usd: totals.usd }, lines);
      for (const data of [await quick.arrayBuffer(), reopened.output('arraybuffer')]) {
        const task = getDocument({ data, verbosity: 0 });
        try {
          const doc = await task.promise;
          const page = await doc.getPage(1);
          const content = await page.getTextContent();
          const text = content.items.filter(item => 'str' in item);
          const header = text.map(item => item.str).join(' ').replace(/\s+/g, ' ');
          expect(header).toContain('Scope: ' + scope);
          expect(header).toContain('TOTAL ESTIMATE ' + formatUsd(totals.usd));
          const start = text.findIndex(item => item.str.startsWith('Scope:'));
          const end = text.findIndex(item => /^(Wall Material|Labour):/.test(item.str));
          const rows = text.slice(start, end).filter(item => item.str.trim());
          expect(rows.every(item => item.transform[4] + item.width <= page.view[2] - 50)).toBe(true);
          expect(rows.at(-1)!.transform[5] - text[end].transform[5]).toBeGreaterThan(10);
        } finally {
          await task.destroy();
        }
      }
    }
  });

  it('creates a project with the exact limit and all chosen work, including unfunded trades', async () => {
    const status = { substructure: 'built', exterior: 'skip' } as const;
    const { project, items, totals } = payload(status);
    const { project: saved } = await createProject({ name: 'House', ...project });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      budget_target_usd: 1250.50,
      scope: 'entire_house',
      selected_stages: ['superstructure', 'roofing', 'finishing', 'services'],
    }));
    expect(project.description).toContain('$1,250.50');
    expect(formatScopeLabel(project)).toBe('Structural Walls & Frame, Roofing, Interior & Finishing, Plumbing & Electrical');
    expect(items).toEqual(details.filter(line => !['substructure', 'labor_substructure', 'exterior', 'labor_exterior'].includes(line.category)));
    expect(items.map(line => line.materialId)).toEqual(expect.arrayContaining(['kitchen-units', 'geyser-150', 'labor-plumbing']));
    expect(totals.usd).toBeGreaterThan(project.budget_target_usd);
    expect(totals.usd).toBeCloseTo(items.reduce((sum, item) => sum + item.totalUsd, 0), 2);
    expect(projectMoney({ estimateUsd: totals.usd, limitUsd: saved?.budget_target_usd, spentUsd: 0 }))
      .toMatchObject({ limitUsd: 1250.50, estimateUsd: totals.usd });
    expect(filterProjects([saved!], { scopeFilter: 'entire_house', searchQuery: '', sortBy: 'updated_desc', statusFilter: 'all' })).toEqual([]);
    expect(payload(status, totals.usd * 2).project.selected_stages).toEqual(project.selected_stages);
  });

  it('uses the full-house convention even with a small budget and unticked extras', () => {
    const { project, items } = payload({});
    expect(project).toMatchObject({ scope: 'entire_house', selected_stages: null });
    expect(formatScopeLabel(project)).toBe('Full House');
    expect(items).toEqual(details);
  });

  it('keeps a single stage and its labour without excluded finishing or services', () => {
    const { project, items } = payload({ substructure: 'built', superstructure: 'built', finishing: 'skip', exterior: 'skip' });
    expect(project).toMatchObject({ scope: 'roofing', selected_stages: ['roofing'] });
    expect(new Set(items.map(item => item.category))).toEqual(new Set(['roofing', 'labor_roofing']));
  });

  it('expands the interior even when it is the only choice', () => {
    const { project } = payload({ substructure: 'built', superstructure: 'built', roofing: 'built', exterior: 'skip' });
    expect(project).toMatchObject({ scope: 'entire_house', selected_stages: ['finishing', 'services'] });
  });

  it('retains deferred exterior work when it is the only stage left', () => {
    const { project, items } = payload({ substructure: 'built', superstructure: 'built', roofing: 'built', finishing: 'built' });
    expect(project).toMatchObject({ scope: 'exterior', selected_stages: ['exterior'] });
    expect(items.some(item => item.materialId === 'durawall-panel')).toBe(true);
  });
});
