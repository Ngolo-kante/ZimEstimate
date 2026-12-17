import { Children, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVisionTakeoff as renderWizard } from '@/hooks/useVisionTakeoff';
import { generateBOQ } from '@/lib/calculations';
import { DEFAULT_CONFIG, INITIAL_STATE, planMaterialSummary, type VisionConfig } from '@/lib/vision/types';
import { formatPdfRate, getBOQDocumentBlob } from '@/lib/pdf-export';
import ConfigurationStep from './ConfigurationStep';
import BOQResultsStep from './BOQResultsStep';

const hooks = vi.hoisted(() => ({ cursor: 0, values: [] as unknown[] }));
const download = vi.hoisted(() => vi.fn<typeof import('@/lib/pdf-export').exportBOQToPDF>());
vi.mock('@/lib/loadPdfExport', () => ({ loadPdfExport: async () => ({ exportBOQToPDF: download }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
vi.mock('@/components/providers/AuthProvider', () => ({ useAuth: () => ({}) }));
vi.mock('@/components/ui/CurrencyToggle', () => ({ useCurrency: () => ({ formatPrice: String }) }));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useEffect: () => {},
  useRef: (current: unknown) => ({ current }),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useState: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = typeof initial === 'function' ? initial() : initial;
    return [hooks.values[index], (next: unknown) => {
      hooks.values[index] = typeof next === 'function' ? next(hooks.values[index]) : next;
    }];
  },
}));

const editedRooms = [{
  id: 'r', name: 'Room', area: 120, dimensions: { length: 12, width: 10 },
  position: { x: 0, y: 0, width: 100, height: 100 }, wallType: 'external' as const, isEdited: false,
}];
const projectInfo = { ...INITIAL_STATE.projectInfo, name: 'Test', locationType: 'rural' as const };

function wizard() {
  hooks.cursor = 0;
  return renderWizard();
}

function restore(config: VisionConfig) {
  wizard().restoreResults({ projectInfo, config, editedRooms, generatedBOQ: generateBOQ(editedRooms, [], config) });
}

// Exercise the actual step callbacks without a browser.
type Props = {
  label?: string; children?: ReactNode; primary?: ReactNode; title?: string;
  onClick?: () => void; onChange?: (event: { target: { value: string } }) => void;
  'aria-pressed'?: boolean;
};
function elements(tree: ReactNode) {
  const result: React.ReactElement<Props>[] = [];
  Children.forEach(tree, child => {
    if (!isValidElement<Props>(child)) return;
    result.push(child, ...elements(child.props.children));
  });
  return result;
}

function group(label: string) {
  const plan = wizard();
  expect(plan.state.step).toBe('config');
  const tree = ConfigurationStep({
    config: plan.state.config, groundFloorAreaM2: 120, onUpdate: plan.updateConfig,
    onBack: vi.fn(), onConfirm: plan.confirmConfig,
  });
  const field = elements(tree).find(el => el.props.label === label)!;
  if (typeof field.type !== 'function') throw Error('Missing ' + label);
  const renderGroup = field.type as (props: Props) => ReactNode;
  const controls = renderGroup(field.props);
  return {
    markup: renderToStaticMarkup(controls),
    button: (id: string) => elements(controls).find(el => el.key === id && el.type === 'button')!.props,
    promote: (value: string) => elements(controls).find(el => el.type === 'select')!.props.onChange!({ target: { value } }),
  };
}

function results() {
  const plan = wizard();
  const { state } = plan;
  expect(state.step).toBe('results');
  const tree = BOQResultsStep({
    review: plan.review, projectInfo, items: state.generatedBOQ, config: state.config, editedRooms,
    areas: plan.areas, totals: plan.boqTotals, onItemUpdate: plan.updateBOQItem, onItemRemove: plan.removeBOQItem,
    onBack: () => plan.goToStep('config'), onStartOver: plan.reset, onSaveFailure: vi.fn(), pending: null, autoSave: false,
  });
  const nodes = elements(tree);
  return {
    markup: renderToStaticMarkup(nodes.find(el => el.props.primary)!.props.primary),
    back: nodes.find(el => el.type === 'button' && Children.toArray(el.props.children).includes('Back to Configuration'))!.props.onClick!,
    exportPdf: nodes.find(el => el.props.title === 'Download PDF')!.props.onClick!,
  };
}

beforeEach(() => {
  hooks.values = [];
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('plan material selection', () => {
  it('keeps a restored single choice through project info while retaining fresh rural defaults', () => {
    wizard().updateProjectInfo(projectInfo);
    wizard().confirmProjectInfo();
    expect(wizard().state.config.brickType).toBe('farm');
    restore(DEFAULT_CONFIG);
    const review = results();
    expect(review.markup).toContain('Wall material priced</dt><dd>Red Common Brick');
    expect(review.markup).toContain('Cement priced for mortar and concrete</dt><dd>Standard Cement 32.5N');
    expect(review.markup).not.toContain('alternative');
    review.back();
    wizard().goToStep('project_info');
    wizard().confirmProjectInfo();
    group('Wall material').button('common').onClick!();
    group('Cement grade').button('cement_325').onClick!();
    expect(wizard().state.config).toMatchObject({ brickType: ['common'], cementType: ['cement_325'] });
  });

  it('promotes both alternatives, returns from results and names the next primary before removal', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    restore(DEFAULT_CONFIG);
    results().back();
    group('Wall material').button('farm').onClick!();
    group('Wall material').button('blocks_6inch').onClick!();
    group('Cement grade').button('cement_425').onClick!();
    expect(wizard().state.config).toMatchObject({ brickType: ['common', 'farm', 'blocks_6inch'], cementType: ['cement_325', 'cement_425'] });
    group('Wall material').promote('farm');
    group('Cement grade').promote('cement_425');
    wizard().confirmConfig();
    vi.runAllTimers();
    const review = results();
    expect(review.markup).toContain('Wall material priced</dt><dd>Farm Brick');
    expect(review.markup).toContain('Wall alternatives (not priced separately)</dt><dd>Red Common Brick');
    expect(review.markup).toContain('Cement priced for mortar and concrete</dt><dd>Rapid Cement 42.5R');
    expect(review.markup).toContain('Cement alternative (not priced separately)</dt><dd>Standard Cement 32.5N');
    review.back();
    expect(wizard().state.config).toMatchObject({ brickType: ['farm', 'common', 'blocks_6inch'], cementType: ['cement_425', 'cement_325'] });
    expect(group('Wall material').markup).toContain('If you remove Farm Brick, Red Common Brick becomes primary.');
    expect(group('Cement grade').markup).toContain('If you remove Rapid Cement 42.5R, Standard Cement 32.5N becomes primary.');
    group('Wall material').button('farm').onClick!();
    group('Cement grade').button('cement_425').onClick!();
    expect(group('Wall material').button('farm')['aria-pressed']).toBe(false);
    expect(group('Wall material').markup).toContain('Primary for costing</strong> · Red Common Brick');
    expect(group('Cement grade').markup).toContain('Primary for costing</strong> · Standard Cement 32.5N');
  });

  it('keeps the first entries of a legacy draft and prints names, alternatives and precise rates in the PDF', async () => {
    restore({
      ...DEFAULT_CONFIG, brickType: ['farm', 'common', 'blocks_6inch', 'blocks_8inch', 'face_brick'],
      cementType: ['cement_425', 'cement_325'],
    });
    await results().exportPdf();
    const data = download.mock.calls[0][0];
    const pdf = getBOQDocumentBlob(data);
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: await pdf.arrayBuffer(), verbosity: 0 });
    try {
      const doc = await task.promise;
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const content = await (await doc.getPage(n)).getTextContent();
        pages.push(content.items.map(item => 'str' in item ? item.str : '').join(' ').replace(/\s+/g, ' '));
      }
      expect(pages[0]).toContain('Wall material priced: Farm Brick');
      expect(pages[0]).toContain('Wall alternatives (not priced separately): Red Common Brick, 6" Cement Block, 8" Cement Block, Face Brick');
      expect(pages[0]).toContain('Cement priced for mortar and concrete: Rapid Cement 42.5R');
      expect(pages[0]).toContain('Cement alternative (not priced separately): Standard Cement 32.5N');
      expect(pages[0]).toContain('Plaster and floor screed: Standard Cement 32.5N');
      for (const name of ['Farm Brick (Walls)', 'Rapid Cement 42.5R (Wall Mortar)']) {
        const line = data.items.find(item => item.material_name === name)!;
        expect(pages.join(' ')).toContain(formatPdfRate(line.unit_price_usd, 'USD'));
      }
    } finally {
      await task.destroy();
    }
  });

  it('distinguishes face brick backing and leaves unrelated stages alone', () => {
    const config: VisionConfig = { ...DEFAULT_CONFIG, brickType: ['face_brick', 'farm'] };
    expect(planMaterialSummary(config)).toContainEqual({ label: 'Foundations / Backing and inside walls', value: 'Red Common Brick' });
    expect(planMaterialSummary({ ...config, scope: 'roofing' })).toEqual([]);
  });
});
