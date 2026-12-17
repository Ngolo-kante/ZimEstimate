import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { getScaledPriceZwg } from '@/lib/boqPricing';
import { LOCATION_PROCEDURE_RULES, SoilType } from '@/lib/buildFlowRules';
import { calculateBoqHealth, type BoqHealthCategoryInput, type BoqHealthResult } from '@/lib/boqHealth';
import { STAGE_COMPLIANCE_REQUIREMENTS } from '@/lib/compliance';
import { BrickType, CementType } from '@/lib/vision/types';
import type { FinishLevel } from '@/lib/calculations';
import type { RoofCovering, RoofShape } from '@/lib/calculations/roofingOptions';
import { OWN_FIGURE_NOTE, type ResidentialDensity } from '@/lib/projectFees';
import { DEFAULT_HOUSE_EXTRAS, type HouseExtras } from '@/lib/houseExtras';
import { cleanLaborRates, isLaborCategory, isTradeLaborLine, type LaborRates } from '@/lib/calculations/laborSubstages';
import type { RoomInstance } from '@/app/boq/new/components/room-builder/types';

export type SiteSlopeType = 'flat' | 'gentle' | 'moderate' | 'steep';
export type CertificateStatus = 'pending' | 'in_progress' | 'done';
export type LaborPreference = 'materials_only' | 'materials_labor' | null;
export type ProjectScope = 'entire' | 'stage';

export const BOQ_MILESTONE_IDS = [
  'substructure',
  'superstructure',
  'roofing',
  'finishing',
  'services',
  'exterior',
  'labor',
  'project_fees',
] as const;

export type BoqMilestoneId = (typeof BOQ_MILESTONE_IDS)[number];

export const DEFAULT_ROOM_INPUTS = {
  bedrooms: '',
  ensuiteBedrooms: '',
  bathrooms: '',
  guestToilet: '',
  livingRoom: '',
  diningRoom: '',
  kitchen: '',
  pantry: '',
  scullery: '',
  study: '',
  garage1: '',
  garage2: '',
  veranda: '',
  passage: '',
  storeRoom: '',
};

export type RoomInputKey = keyof typeof DEFAULT_ROOM_INPUTS;

export interface ProjectDetailsState {
  projectType: string;
  name: string;
  locationType: string;
  locationCity: string;
  specificLocation: string;
  soilType: SoilType | '';
  siteSlope: SiteSlopeType | '';
  floorPlanSize: string;
  standSize: string;
  buildingType: string;
  wallHeight: string;
  brickTypes: BrickType[];
  cementTypes: CementType[];
  // Null until answered. It used to default to 'standard', which meant an
  // estimate carried a finish assumption the user had never made — and neither
  // they nor we could tell a deliberate 'standard' from a question skipped.
  // 'not_sure' is an answer: use the default, but record that it was not chosen.
  finishLevel: FinishLevel | 'not_sure' | null;
  roofCovering: RoofCovering;
  roofShape: RoofShape;
  /** Prices the council fee lines (plan approval, inspections, certificate). */
  residentialDensity: ResidentialDensity;
  /** Septic, borehole, solar, site setup… (lib/houseExtras.ts). Optional for older saved state. */
  houseExtras?: HouseExtras;
  /** The user's labour percentages by stage; a missing stage uses 35%. */
  laborRates?: LaborRates;
  roomInputs: Record<RoomInputKey, string>;
}

export interface BOQItem {
  id: string;
  materialId: string;
  materialName: string;
  quantity: number | null;
  unit: string;
  averagePriceUsd: number;
  averagePriceZwg: number;
  actualPriceUsd: number;
  actualPriceZwg: number;
  description?: string;
  category?: string;
  calculatedQuantity?: number;
  isOverridden?: boolean;
  isEnablementCost?: boolean;
}

export const QUOTE_PENDING = 'Add from your quote';

// Notes survive a project save. Keep the calculation text intact so the
// estimator can still match two uses of the same material after a rate edit.
export function calculationNote(description = ''): string {
  // Extras include their own prompt. Keep the reason and show one prompt
  // only while the rate is outstanding.
  const base = description.replace(/^Add your quote — no published/, 'No published');
  for (const note of [QUOTE_PENDING, OWN_FIGURE_NOTE]) {
    if (base === note) return '';
    if (base.endsWith(`\n${note}`)) return base.slice(0, -note.length - 1);
  }
  return base;
}

export function needsQuote(item: BOQItem): boolean {
  return item.actualPriceUsd === 0 && !item.description?.endsWith(OWN_FIGURE_NOTE) && !isTradeLaborLine(item.materialId);
}

export function isContingency(item: BOQItem): boolean {
  // Older drafts used one shared material ID per stage.
  return item.materialId.startsWith('contingency-') || item.materialId === `${item.category}-allowance`;
}

export function quoteDescription(item: BOQItem | undefined, note: typeof QUOTE_PENDING | typeof OWN_FIGURE_NOTE) {
  if (!item || isContingency(item) || item.materialId.startsWith('project-fee-')) return note;
  if (isTradeLaborLine(item.materialId)) return item.description;
  const base = calculationNote(item.description);
  return base ? `${base}\n${note}` : note;
}

export function quotedRate(price: number | null, item?: BOQItem) {
  const usd = price ?? 0;
  return {
    actualPriceUsd: usd,
    actualPriceZwg: item && !item.materialId.startsWith('project-fee-')
      ? getScaledPriceZwg(usd, item.averagePriceUsd, item.averagePriceZwg, 30)
      : usd * 30,
    description: quoteDescription(item, price === null ? QUOTE_PENDING : OWN_FIGURE_NOTE),
    isOverridden: true,
  };
}

export interface MilestoneData {
  id: BoqMilestoneId;
  label?: string;
  items: BOQItem[];
  expanded: boolean;
}

export interface TemporaryWorkSelection {
  id: string;
  label: string;
  description: string;
  unit: string;
  enabled: boolean;
  quantity: string;
  unitPriceUsd: string;
}

export interface GeotechDocumentSummary {
  id: string;
  fileName: string;
  createdAt: string;
}

interface ReviewData {
  geotechDocument: GeotechDocumentSummary | null;
  preConstructionChecks: Record<string, boolean>;
  certificateTracker: Record<string, CertificateStatus>;
}

export interface BoqReview extends ReviewData {
  togglePreConstructionCheck: (ruleId: string) => void;
  setCertificateStatus: (certId: string, status: CertificateStatus) => void;
}

interface BoqWizardState extends BoqReview {
  // Project details
  projectDetails: ProjectDetailsState;
  updateProjectDetails: (updates: Partial<ProjectDetailsState>) => void;

  // Where in the wizard the user is. Persisted with the answers because these
  // used to be component state: after a redirect to sign in, every answer came
  // back from localStorage but the step reset to zero, so the user landed on
  // question one with a full form behind them and had to click through the
  // whole wizard again to reach their BOQ. It read as losing the work.
  currentStep: number;
  setCurrentStep: (step: number) => void;
  /** Furthest step actually reached, so navigation stays open up to it. */
  maxStepReached: number;
  setMaxStepReached: (step: number) => void;

  // Geometry mode
  geometryMode: 'quick' | 'detailed' | 'upload' | null;
  setGeometryMode: (mode: 'quick' | 'detailed' | 'upload' | null) => void;
  detailedRooms: RoomInstance[];
  setDetailedRooms: (rooms: RoomInstance[]) => void;
  totalWindows: number;
  setTotalWindows: (value: number) => void;
  totalDoors: number;
  setTotalDoors: (value: number) => void;

  // Scope
  projectScope: ProjectScope;
  setProjectScope: (scope: ProjectScope) => void;
  selectedStages: string[];
  setSelectedStages: (stages: string[]) => void;
  toggleStage: (stageId: string, included: boolean) => void;

  // Labor
  laborType: LaborPreference;
  setLaborType: (labor: LaborPreference) => void;

  // BOQ data
  milestonesState: MilestoneData[];
  setMilestonesState: (milestones: MilestoneData[]) => void;
  updateMilestoneItemQuantity: (milestoneId: string, itemId: string, quantity: number) => void;
  updateMilestoneItem: (milestoneId: string, itemId: string, updates: Omit<Partial<BOQItem>, 'actualPriceUsd'> & { actualPriceUsd?: number | null }) => void;
  removeMilestoneItem: (milestoneId: string, itemId: string) => void;
  addMilestoneItem: (milestoneId: string, item: BOQItem) => void;
  toggleMilestoneExpanded: (milestoneId: string) => void;

  // Site setup
  temporaryWorksSelections: TemporaryWorkSelection[];
  setTemporaryWorksSelections: (selections: TemporaryWorkSelection[]) => void;
  toggleTemporaryWork: (id: string, enabled: boolean) => void;
  updateTemporaryWorkSelection: (id: string, updates: Partial<TemporaryWorkSelection>) => void;
  includeSepticTank: boolean;
  setIncludeSepticTank: (include: boolean) => void;
  septicDimensions: {
    length: string;
    width: string;
    height: string;
    unitPriceUsd: string;
  };
  updateSepticDimensions: (dimensions: Partial<BoqWizardState['septicDimensions']>) => void;

  setGeotechDocument: (doc: GeotechDocumentSummary | null) => void;

  /** Per-field validation errors from the last blocked step, keyed by field name. */
  validationErrors: Record<string, string>;
  setValidationErrors: (errors: Record<string, string>) => void;

  // Computed selectors
  getVisibleMilestones: () => MilestoneData[];
  getTotalEstimateUSD: () => number;
  getTotalEstimateZWG: (exchangeRate: number) => number;
  getBoqHealth: () => BoqHealthResult;

  // Reset
  resetWizard: () => void;
  reset: () => void;
}

const initialProjectDetails: ProjectDetailsState = {
  projectType: '',
  name: '',
  locationType: '',
  locationCity: '',
  specificLocation: '',
  soilType: '',
  siteSlope: '',
  floorPlanSize: '',
  standSize: '',
  buildingType: '',
  wallHeight: '2.7',
  brickTypes: ['common'],
  cementTypes: ['cement_325'],
  finishLevel: null,
  roofCovering: 'ibr_05',
  roofShape: 'hipped',
  residentialDensity: 'low',
  houseExtras: DEFAULT_HOUSE_EXTRAS,
  roomInputs: { ...DEFAULT_ROOM_INPUTS },
};

const milestoneLabels: Record<BoqMilestoneId, string> = {
  substructure: 'Substructure',
  superstructure: 'Superstructure',
  roofing: 'Roofing',
  finishing: 'Finishing',
  services: 'Plumbing & Electrical',
  exterior: 'Exterior Works',
  labor: 'Other labour',
  project_fees: 'Professional & Statutory Fees',
};

const initialMilestonesState: MilestoneData[] = BOQ_MILESTONE_IDS.map((id) => ({
  id,
  label: milestoneLabels[id],
  items: [],
  expanded: true,
}));

const defaultPreConstructionChecks = LOCATION_PROCEDURE_RULES.reduce<Record<string, boolean>>((acc, rule) => {
  acc[rule.id] = false;
  return acc;
}, {});

const defaultCertificateTracker = STAGE_COMPLIANCE_REQUIREMENTS.reduce<Record<string, CertificateStatus>>((acc, requirement) => {
  acc[requirement.id] = 'pending';
  return acc;
}, {});

// Both builders start from the same defaults, but only the manual draft persists.
export function initialReview(): ReviewData {
  return {
    geotechDocument: null,
    preConstructionChecks: { ...defaultPreConstructionChecks },
    certificateTracker: { ...defaultCertificateTracker },
  };
}

export function reviewActions(update: (change: (state: ReviewData) => ReviewData) => void) {
  return {
    togglePreConstructionCheck: (ruleId: string) => update((state) => ({
      ...state,
      preConstructionChecks: {
        ...state.preConstructionChecks,
        [ruleId]: !state.preConstructionChecks[ruleId],
      },
    })),
    setCertificateStatus: (certId: string, status: CertificateStatus) => update((state) => ({
      ...state,
      certificateTracker: { ...state.certificateTracker, [certId]: status },
    })),
  };
}

function getInitialState(): Omit<BoqWizardState,
  | 'updateProjectDetails'
  | 'setCurrentStep'
  | 'setMaxStepReached'
  | 'setGeometryMode'
  | 'setDetailedRooms'
  | 'setTotalWindows'
  | 'setTotalDoors'
  | 'setProjectScope'
  | 'setSelectedStages'
  | 'toggleStage'
  | 'setLaborType'
  | 'setMilestonesState'
  | 'updateMilestoneItemQuantity'
  | 'updateMilestoneItem'
  | 'removeMilestoneItem'
  | 'addMilestoneItem'
  | 'toggleMilestoneExpanded'
  | 'setTemporaryWorksSelections'
  | 'toggleTemporaryWork'
  | 'updateTemporaryWorkSelection'
  | 'setIncludeSepticTank'
  | 'updateSepticDimensions'
  | 'setGeotechDocument'
  | 'setValidationErrors'
  | 'togglePreConstructionCheck'
  | 'setCertificateStatus'
  | 'getVisibleMilestones'
  | 'getTotalEstimateUSD'
  | 'getTotalEstimateZWG'
  | 'getBoqHealth'
  | 'resetWizard'
  | 'reset'> {
  return {
    projectDetails: { ...initialProjectDetails },
    currentStep: 0,
    maxStepReached: 0,
    geometryMode: null,
    detailedRooms: [],
    totalWindows: 0,
    totalDoors: 0,
    projectScope: 'entire',
    selectedStages: ['substructure', 'superstructure'],
    laborType: 'materials_only',
    milestonesState: initialMilestonesState.map((milestone) => ({ ...milestone, items: [] })),
    temporaryWorksSelections: [],
    includeSepticTank: false,
    septicDimensions: {
      length: '3',
      width: '2',
      height: '2',
      unitPriceUsd: '95',
    },
    ...initialReview(),
    validationErrors: {},
  };
}

function calculateVisibleMilestones(state: Pick<BoqWizardState, 'projectScope' | 'selectedStages' | 'laborType' | 'milestonesState'>): MilestoneData[] {
  return state.milestonesState.filter((milestone) => {
    if (milestone.id === 'project_fees') return true;
    if (milestone.id === 'labor') { // Legacy / hand-added labour section.
      return milestone.items.length > 0 && state.laborType === 'materials_labor';
    }

    if (state.projectScope === 'stage') {
      return state.selectedStages.includes(milestone.id);
    }

    return true;
  });
}

function totalForMilestones(milestones: MilestoneData[]): number {
  return milestones.reduce((sum, milestone) => {
    const milestoneTotal = milestone.items.reduce((itemSum, item) => {
      const qty = item.quantity ?? 0;
      return itemSum + (qty * item.actualPriceUsd);
    }, 0);

    return sum + milestoneTotal;
  }, 0);
}

export const useBoqWizardStore = create<BoqWizardState>()(
  persist(
    (set, get) => ({
  ...getInitialState(),

  updateProjectDetails: (updates) => set((state) => ({
    projectDetails: { ...state.projectDetails, ...updates },
  })),

  setCurrentStep: (step) =>
    set((state) => ({ currentStep: step, maxStepReached: Math.max(state.maxStepReached, step) })),
  setMaxStepReached: (step) => set((state) => ({ maxStepReached: Math.max(state.maxStepReached, step) })),
  setGeometryMode: (mode) => set({ geometryMode: mode }),
  setDetailedRooms: (rooms) => set({ detailedRooms: rooms }),
  setTotalWindows: (value) => set({ totalWindows: Math.max(0, value) }),
  setTotalDoors: (value) => set({ totalDoors: Math.max(0, value) }),

  setProjectScope: (scope) => set((state) => ({
    projectScope: scope,
    selectedStages: scope === 'entire'
      ? state.selectedStages
      : state.selectedStages.length > 0
        ? state.selectedStages
        : ['substructure'],
  })),

  setSelectedStages: (stages) => set({ selectedStages: Array.from(new Set(stages)) }),

  toggleStage: (stageId, included) => set((state) => ({
    selectedStages: included
      ? Array.from(new Set([...state.selectedStages, stageId]))
      : state.selectedStages.filter((stage) => stage !== stageId),
  })),

  setLaborType: (labor) => set({ laborType: labor }),

  setMilestonesState: (milestones) => set((state) => {
    const existingExpanded = new Map(state.milestonesState.map((m) => [m.id, m.expanded]));
    return {
      milestonesState: milestones.map((milestone) => ({
        ...milestone,
        expanded: existingExpanded.get(milestone.id) ?? milestone.expanded,
      })),
    };
  }),

  updateMilestoneItemQuantity: (milestoneId, itemId, quantity) => set((state) => ({
    milestonesState: state.milestonesState.map((milestone) =>
      milestone.id === milestoneId
        ? {
          ...milestone,
          items: milestone.items.map((item) =>
            item.id === itemId
              ? {
                ...item,
                quantity,
                isOverridden: true,
              }
              : item
          ),
        }
        : milestone
    ),
  })),

  updateMilestoneItem: (milestoneId, itemId, updates) => set((state) => ({
    milestonesState: state.milestonesState.map((milestone) =>
      milestone.id === milestoneId
        ? {
          ...milestone,
          items: milestone.items.map((item) => {
            if (item.id !== itemId) return item;
            const { actualPriceUsd, ...rest } = updates;
            if (actualPriceUsd === undefined) return { ...item, ...rest };
            if (actualPriceUsd !== null && (!Number.isFinite(actualPriceUsd) || actualPriceUsd < 0)) return item;
            return { ...item, ...rest, ...quotedRate(actualPriceUsd, item) };
          }),
        }
        : milestone
    ),
  })),

  removeMilestoneItem: (milestoneId, itemId) => set((state) => ({
    milestonesState: state.milestonesState.map((milestone) =>
      milestone.id === milestoneId
        ? {
          ...milestone,
          items: milestone.items.filter((item) => item.id !== itemId),
        }
        : milestone
    ),
  })),

  addMilestoneItem: (milestoneId, newItem) => set((state) => ({
    milestonesState: state.milestonesState.map((milestone) => {
      if (milestone.id !== milestoneId) {
        return milestone;
      }

      const existingItem = milestone.items.find((item) => item.materialId === newItem.materialId);
      if (existingItem) {
        return {
          ...milestone,
          items: milestone.items.map((item) =>
            item.materialId === newItem.materialId
              ? {
                ...item,
                quantity: Number(((item.quantity || 0) + (newItem.quantity || 0)).toFixed(2)),
                isEnablementCost: newItem.isEnablementCost ? true : item.isEnablementCost,
              }
              : item
          ),
        };
      }

      return {
        ...milestone,
        items: [newItem, ...milestone.items],
      };
    }),
  })),

  toggleMilestoneExpanded: (milestoneId) => set((state) => ({
    milestonesState: state.milestonesState.map((milestone) =>
      milestone.id === milestoneId
        ? { ...milestone, expanded: !milestone.expanded }
        : milestone
    ),
  })),

  setTemporaryWorksSelections: (selections) => set({ temporaryWorksSelections: selections }),

  toggleTemporaryWork: (id, enabled) => set((state) => ({
    temporaryWorksSelections: state.temporaryWorksSelections.map((selection) =>
      selection.id === id ? { ...selection, enabled } : selection
    ),
  })),

  updateTemporaryWorkSelection: (id, updates) => set((state) => ({
    temporaryWorksSelections: state.temporaryWorksSelections.map((selection) =>
      selection.id === id ? { ...selection, ...updates } : selection
    ),
  })),

  setIncludeSepticTank: (include) => set({ includeSepticTank: include }),

  updateSepticDimensions: (dimensions) => set((state) => ({
    septicDimensions: { ...state.septicDimensions, ...dimensions },
  })),

  setGeotechDocument: (doc) => set({ geotechDocument: doc }),

  setValidationErrors: (errors) => set({ validationErrors: errors }),

  ...reviewActions(set),

  getVisibleMilestones: () => {
    const state = get();
    return calculateVisibleMilestones(state);
  },

  getTotalEstimateUSD: () => {
    const visibleMilestones = calculateVisibleMilestones(get());
    return totalForMilestones(visibleMilestones);
  },

  getTotalEstimateZWG: (exchangeRate) => {
    const totalUsd = totalForMilestones(calculateVisibleMilestones(get()));
    return totalUsd * exchangeRate;
  },

  getBoqHealth: () => {
    const visibleMilestones = calculateVisibleMilestones(get())
      .filter((milestone) => milestone.id !== 'labor' && milestone.id !== 'project_fees');

    const healthInputs = visibleMilestones.map((milestone) => ({
      category: milestone.id,
      itemIdsWithQty: milestone.items
        .filter((item) => !isLaborCategory(item.category) && (item.quantity || 0) > 0)
        .map((item) => item.materialId),
    })) as BoqHealthCategoryInput[];

    return calculateBoqHealth(healthInputs);
  },

  resetWizard: () => set(getInitialState()),
  reset: () => set(getInitialState()),
    }),
    {
      // The wizard runs to six steps and advertises ~12 minutes. Autosave only
      // covers signed-in users with a project row, so without this an anonymous
      // visitor lost everything to a refresh or a closed tab.
      name: 'zimestimate-boq-wizard',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // Rehydrate explicitly on mount so the server-rendered markup and the
      // first client render agree.
      skipHydration: true,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<BoqWizardState>;
        return { ...current, ...saved, projectDetails: {
          ...current.projectDetails, ...saved.projectDetails,
          laborRates: cleanLaborRates(saved.projectDetails?.laborRates ?? current.projectDetails.laborRates),
        } };
      },
      partialize: (state) => ({
        projectDetails: state.projectDetails,
        currentStep: state.currentStep,
        maxStepReached: state.maxStepReached,
        geometryMode: state.geometryMode,
        detailedRooms: state.detailedRooms,
        totalWindows: state.totalWindows,
        totalDoors: state.totalDoors,
        projectScope: state.projectScope,
        selectedStages: state.selectedStages,
        laborType: state.laborType,
        milestonesState: state.milestonesState,
        temporaryWorksSelections: state.temporaryWorksSelections,
        includeSepticTank: state.includeSepticTank,
        septicDimensions: state.septicDimensions,
        geotechDocument: state.geotechDocument,
        preConstructionChecks: state.preConstructionChecks,
        certificateTracker: state.certificateTracker,
      }),
    }
  )
);
