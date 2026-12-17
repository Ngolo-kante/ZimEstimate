import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzePlanFile } from '@/lib/vision/analyzePlan';
import { generateBOQ } from '@/lib/calculations';
import { DEFAULT_CONFIG, INITIAL_STATE } from '@/lib/vision/types';
import { newVisionSave, persistVisionSave } from '@/lib/vision/pendingSave';
import VisionTakeoffWizard from './VisionTakeoffWizard';
import UploadStep from './steps/UploadStep';
import PlanRecovery from './steps/PlanRecovery';
import ProjectInfoStep from './steps/ProjectInfoStep';
import { focusStepHeading, type deferStep } from './StepLoadBoundary';

// Keep the page's hook state across renders in Node. React's server renderer
// handles the actual lazy imports and Suspense inside the selected screen.
const hooks = vi.hoisted(() => ({ cursor: 0, values: [] as unknown[] }));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useEffect: (effect: () => void) => { effect(); },
  useRef: (current: unknown) => ({ current }),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useState: (initial: unknown) => {
    const i = hooks.cursor++;
    if (!(i in hooks.values)) hooks.values[i] = typeof initial === 'function' ? initial() : initial;
    return [hooks.values[i], (next: unknown) => {
      hooks.values[i] = typeof next === 'function' ? next(hooks.values[i]) : next;
    }];
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}) }));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => createElement('a', { href }, children),
}));
vi.mock('framer-motion', () => ({ motion: { div: 'div' }, useReducedMotion: () => true }));
vi.mock('@/components/providers/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'owner' }, isLoading: false }) }));
vi.mock('@/lib/vision/analyzePlan', () => ({ analyzePlanFile: vi.fn() }));
vi.mock('@/lib/productAnalytics', () => ({ captureProductEvent: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ hasSupabaseConfig: false }));

const rooms = [{
  id: 'k', name: 'Kitchen', dimensions: { length: 8, width: 10 }, area: 80,
  position: { x: 0, y: 0, width: 80, height: 70 }, wallType: 'internal' as const, isEdited: true,
}];

function findStep(tree: ReactNode): ReactElement | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue;
    if (child.type === UploadStep || child.type === PlanRecovery || child.type === ProjectInfoStep
      || (typeof child.type === 'function' && child.type.name === 'StepLoadBoundary')) return child;
    const nested = findStep(child.props.children);
    if (nested) return nested;
  }
}

let mountedStep: ReactElement['type'] | undefined;
function screen() {
  hooks.cursor = 0;
  const step = findStep(VisionTakeoffWizard())!;
  // The wizard keys each screen separately. Back unmounts only the step.
  if (step.type !== mountedStep) hooks.values.length = hooks.cursor;
  mountedStep = step.type;
  return step;
}

type Boundary = ReturnType<typeof deferStep>;
function boundary() {
  const step = screen();
  return (step.type as Boundary)(step.props as Parameters<Boundary>[0]);
}

async function settled(tree: ReactNode) {
  const stream = await renderToReadableStream(tree);
  await stream.allReady;
  return new Response(stream).text();
}

beforeEach(() => {
  hooks.values = [];
  vi.stubGlobal('window', { location: { search: '' }, setTimeout: (done: () => void) => done() });
  vi.mocked(analyzePlanFile).mockResolvedValue({
    rooms, walls: [], doors: 1, windows: 2, totalArea: 80, confidence: 90, imageWidth: 100, imageHeight: 100,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.doUnmock('./FloorPlanEditor/FloorPlanEditor');
  vi.doUnmock('./steps/ConfigurationStep');
  vi.doUnmock('./steps/BOQResultsStep');
});

async function upload() {
  const step = screen();
  expect(step.type).toBe(UploadStep);
  await (step.props as Parameters<typeof UploadStep>[0]).onFileSelect(new File([], 'plan.png', { type: 'image/png' }));
}

describe('plan step downloads', () => {
  it('keeps upload and plan recovery available without the editor', async () => {
    const editor = vi.fn();
    vi.doMock('./FloorPlanEditor/FloorPlanEditor', editor);
    vi.mocked(analyzePlanFile).mockRejectedValueOnce(new Error('offline'));
    await upload();
    const recovery = screen();
    expect(recovery.type).toBe(PlanRecovery);
    expect(recovery.props).toMatchObject({ onRetry: expect.any(Function), onMarkRooms: expect.any(Function), onEnterArea: expect.any(Function) });
    expect(editor).not.toHaveBeenCalled();
  });

  it('retries a failed editor download with the original rooms and no second analysis', async () => {
    vi.doMock('./FloorPlanEditor/FloorPlanEditor', () => { throw Error('chunk blocked'); });
    await upload();
    const first = boundary();
    const loading = renderToStaticMarkup(first.props.fallback);
    expect(loading).toContain('role="status"');
    expect(loading).toContain('Loading the room editor');
    const failed = await settled(first);
    expect(failed).toContain('role="alert"');
    expect(failed).toContain('Try again');
    expect(failed).toContain('Back to upload');
    expect(failed).toContain('/boq/new?method=manual');

    const editor = vi.fn<(props: unknown) => string>(() => 'Editor ready');
    vi.doMock('./FloorPlanEditor/FloorPlanEditor', () => ({ default: editor }));
    first.props.children.props.retry();
    expect(await settled(boundary())).toContain('Editor ready');
    expect(editor.mock.calls[0][0]).toMatchObject({ rooms });
    expect(analyzePlanFile).toHaveBeenCalledTimes(1);
  });

  it('resumes directly into results after sign-in and cancels auto-save on Back', async () => {
    const records = new Map<string, string>();
    vi.stubGlobal('localStorage', { setItem: records.set.bind(records), getItem: records.get.bind(records) });
    const draft = newVisionSave({
      projectInfo: { ...INITIAL_STATE.projectInfo, name: 'Home' }, editedRooms: rooms,
      config: DEFAULT_CONFIG, generatedBOQ: generateBOQ(rooms, [], DEFAULT_CONFIG),
    });
    expect(persistVisionSave(draft)).toBe(true);
    window.location.search = `?resume=${draft.id}`;
    vi.doMock('./steps/BOQResultsStep', () => { throw Error('chunk blocked'); });
    expect(screen().type).toBe(UploadStep);
    await new Promise(resolve => setImmediate(resolve));
    const restored = boundary();
    expect(await settled(restored)).toContain('Couldn’t load your estimate');
    const results = vi.fn<(props: unknown) => string>(() => 'Estimate ready');
    vi.doMock('./steps/BOQResultsStep', () => ({ default: results }));
    restored.props.children.props.retry();
    expect(await settled(boundary())).toContain('Estimate ready');
    expect(results.mock.calls[0][0]).toMatchObject({
      pending: { id: draft.id, ownerId: 'owner' }, autoSave: true, items: draft.results.generatedBOQ,
    });
    vi.doMock('./steps/ConfigurationStep', () => { throw Error('chunk blocked'); });
    restored.props.children.props.stepProps.onBack();
    const materials = boundary();
    expect(renderToStaticMarkup(materials.props.fallback)).toContain('Loading material choices');
    expect(await settled(materials)).toContain('Back to project details');
    materials.props.fallback.props.onBack();
    const details = screen();
    expect(details.type).toBe(ProjectInfoStep);
    (details.props as Parameters<typeof ProjectInfoStep>[0]).onConfirm();
    boundary().props.children.props.stepProps.onConfirm();
    expect(await settled(boundary())).toContain('Estimate ready');
    expect(results.mock.calls[1][0]).toMatchObject({ pending: { id: draft.id }, autoSave: false });
    expect(records.size).toBe(1);
    expect(analyzePlanFile).not.toHaveBeenCalled();
  });

  it('focuses the newly mounted heading without scrolling', () => {
    const heading = { hasAttribute: () => false, tabIndex: 0, focus: vi.fn() };
    focusStepHeading({ querySelector: () => heading } as unknown as HTMLElement);
    expect(heading.tabIndex).toBe(-1);
    expect(heading.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});
