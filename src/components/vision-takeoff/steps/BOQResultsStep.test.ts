import { Children, createElement, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, INITIAL_STATE } from '@/lib/vision/types';
import { generateBOQ } from '@/lib/calculations';
import { createProject, saveProjectWithItems } from '@/lib/services/projects';
import { useBoqWizardStore } from '@/store/boqWizardStore';
import { useVisionTakeoff as renderWizardHook } from '@/hooks/useVisionTakeoff';
import ReviewWorkspace from '@/components/boq/ReviewWorkspace';
import BOQResultsStep from './BOQResultsStep';

const { records, hooks, push } = vi.hoisted(() => {
  const records = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  });
  return { records, hooks: { values: [] as unknown[], cursor: 0 }, push: vi.fn() };
});

// Run the wizard hook and the result controls in Node. Run mount effects too:
// opening results used to write the plan's details into the manual draft.
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useEffect: (effect: () => void) => { effect(); },
  useRef: (current: unknown) => ({ current }),
  useCallback: (callback: unknown) => callback,
  useMemo: (calculate: () => unknown) => calculate(),
  useState: (initial: unknown) => {
    const i = hooks.cursor++;
    if (!(i in hooks.values)) hooks.values[i] = typeof initial === 'function' ? initial() : initial;
    return [hooks.values[i], (next: unknown) => {
      hooks.values[i] = typeof next === 'function' ? next(hooks.values[i]) : next;
    }];
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/providers/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'owner' }, isAuthenticated: true }) }));
vi.mock('@/components/ui/CurrencyToggle', () => ({ useCurrency: () => ({ formatPrice: String }) }));
vi.mock('@/lib/services/projects', () => ({
  createProject: vi.fn(async () => ({ project: { id: 'B', owner_id: 'owner' } })),
  saveProjectWithItems: vi.fn(async () => ({ project: { id: 'B' }, items: [] })),
}));

const key = 'zimestimate-boq-wizard';
const draftA = JSON.stringify({
  version: 1,
  state: {
    projectDetails: { name: 'A', locationType: 'urban', locationCity: 'Harare', floorPlanSize: '210' },
    currentStep: 3,
    preConstructionChecks: { city_council_inspection: true },
    certificateTracker: { approved_site_plan: 'done' },
    geotechDocument: { id: 'report-A', fileName: 'A.pdf', createdAt: '2026-12-01' },
  },
});
const editedRooms = [{
  id: 'k', name: 'Kitchen', area: 80, dimensions: { length: 8, width: 10 },
  position: { x: 0, y: 0, width: 80, height: 70 }, wallType: 'internal' as const, isEdited: true,
}];
const planB = {
  projectInfo: { ...INITIAL_STATE.projectInfo, name: 'B', location: 'Ruwa', locationType: 'rural' as const },
  config: DEFAULT_CONFIG, editedRooms, generatedBOQ: generateBOQ(editedRooms, [], DEFAULT_CONFIG),
};

function wizard() {
  hooks.cursor = 0;
  return renderWizardHook();
}

function results() {
  const plan = wizard();
  const { state } = plan;
  expect(state.step).toBe('results');
  const tree = BOQResultsStep({
    review: plan.review, projectInfo: state.projectInfo, items: state.generatedBOQ, config: state.config,
    editedRooms: state.editedRooms, totals: plan.boqTotals, areas: plan.areas,
    onItemUpdate: plan.updateBOQItem, onItemRemove: plan.removeBOQItem,
    onBack: () => plan.goToStep('config'), onStartOver: plan.reset,
    pending: null, autoSave: false, onSaveFailure: vi.fn(),
  });
  const workspace = Children.toArray(tree.props.children).find(child =>
    isValidElement(child) && child.type === ReviewWorkspace);
  if (!isValidElement<Parameters<typeof ReviewWorkspace>[0]>(workspace)) throw Error('Missing review workspace');
  const markup = renderToStaticMarkup(createElement(ReviewWorkspace, {
    ...workspace.props, primary: null, onSave: undefined,
  }));
  return { ...workspace.props, markup };
}

beforeEach(() => {
  hooks.values = [];
  vi.clearAllMocks();
  vi.useFakeTimers();
  useBoqWizardStore.getState().reset();
  records.clear();
  records.set(key, draftA);
});
afterEach(() => vi.useRealTimers());
afterAll(() => vi.unstubAllGlobals());

describe('plan review isolation', () => {
  it.each([false, true])('opens, edits and saves B without changing A (hydrated: %s)', async hydrated => {
    if (hydrated) await useBoqWizardStore.persist.rehydrate();
    const before = useBoqWizardStore.getState();
    wizard().restoreResults(planB);
    const opened = results();
    const review = opened.planReview!;
    expect(opened.markup.split('</label>')[0]).toContain('not applicable');
    expect(opened.markup).not.toContain('checked=""');
    expect(opened.markup).not.toContain('value="done" selected');
    expect(review.locationType).toBe('rural');
    expect(review.preConstructionChecks.city_council_inspection).toBe(false);
    expect(review.certificateTracker.approved_site_plan).toBe('pending');
    expect(review.geotechDocument).toBeNull();
    expect(records.get(key)).toBe(draftA);

    review.togglePreConstructionCheck('rdc_site_visit');
    review.setCertificateStatus('approved_site_plan', 'in_progress');
    wizard().goToStep('config');
    wizard().goToStep('results');
    const back = results();
    expect(back.markup).toContain('checked=""');
    expect(back.markup).toContain('value="in_progress" selected');
    expect(back.planReview!.preConstructionChecks.rdc_site_visit).toBe(true);
    expect(back.planReview!.certificateTracker.approved_site_plan).toBe('in_progress');
    expect(records.get(key)).toBe(draftA);

    const saving = back.onSave!();
    await vi.runAllTimersAsync();
    await saving;
    expect(createProject).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      name: 'B', location: 'Rural - Ruwa', geotech_report_uploaded: false, geotech_report_uploaded_at: null,
      geotech_report_document_id: null, geotech_analysis_mode: 'manual',
    }));
    expect(saveProjectWithItems).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledWith('/projects?saved=B&refresh=1');
    expect(useBoqWizardStore.getState()).toBe(before);
    expect(records.get(key)).toBe(draftA);
    await useBoqWizardStore.persist.rehydrate();
    expect(useBoqWizardStore.getState()).toMatchObject(JSON.parse(draftA).state);
  });

  it.each(['reset', 'clearFile'] as const)('discards review edits on %s', action => {
    wizard().restoreResults(planB);
    const review = wizard().review;
    review.togglePreConstructionCheck('rdc_site_visit');
    review.setCertificateStatus('approved_site_plan', 'done');
    wizard()[action]();
    // Start Over clears everything; another file keeps what the person typed.
    expect(wizard().state.projectInfo).toEqual(action === 'reset' ? INITIAL_STATE.projectInfo : planB.projectInfo);
    expect(wizard().review.preConstructionChecks.rdc_site_visit).toBe(false);
    expect(wizard().review.certificateTracker.approved_site_plan).toBe('pending');
    expect(wizard().review.geotechDocument).toBeNull();
  });

  it('keeps manual compliance edits in the persisted manual draft', async () => {
    await useBoqWizardStore.persist.rehydrate();
    const draft = useBoqWizardStore.getState();
    draft.togglePreConstructionCheck('city_council_inspection');
    draft.setCertificateStatus('approved_site_plan', 'pending');
    expect(JSON.parse(records.get(key)!).state).toMatchObject({
      ...JSON.parse(draftA).state,
      preConstructionChecks: { city_council_inspection: false },
      certificateTracker: { approved_site_plan: 'pending' },
    });
  });

  it('still hydrates and patches the manual draft on deliberate area handoff', async () => {
    wizard().updateProjectInfo(planB.projectInfo);
    await wizard().continueInManualBuilder(92);
    expect(push).toHaveBeenCalledWith('/boq/new?method=manual');
    expect(JSON.parse(records.get(key)!).state).toMatchObject({
      ...JSON.parse(draftA).state,
      projectDetails: { name: 'A', locationCity: 'Harare', specificLocation: 'Ruwa', floorPlanSize: '92' },
    });
  });
});
