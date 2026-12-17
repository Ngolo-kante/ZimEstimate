import type { ProjectSoilType, SiteSlopeType } from '@/lib/database.types';
import type { RoofCovering, RoofShape } from '@/lib/calculations/roofingOptions';
import type { LaborRates } from '@/lib/calculations/laborSubstages';
import type { PrintedSizes, SecondReading } from './planCheck';

// Vision Takeoff Types
// TypeScript interfaces for floor plan analysis and BOQ generation

// ============================================
// ANALYSIS RESULT TYPES
// ============================================

export interface DetectedRoom {
  id: string;
  name: string;
  dimensions: {
    width: number;  // meters
    length: number; // meters
  };
  area: number; // square meters
  position: {
    x: number;      // percentage of image (0-100)
    y: number;
    width: number;
    height: number;
  };
  wallType: 'external' | 'internal';
  isEdited: boolean;
  /** Where these dimensions came from; older saved scans may omit this. */
  dimensionSource?: 'printed' | 'scaled' | 'estimated' | 'unknown' | 'user';
  /** Set only after a person checks the dimensions against their drawing. */
  dimensionsVerified?: boolean;
  manuallyPlaced?: boolean;
}

export type PlanBox = DetectedRoom['position'];

export interface DetectedWall {
  id: string;
  startPoint: { x: number; y: number }; // percentage
  endPoint: { x: number; y: number };
  length: number; // meters
  height: number; // meters (default 2.7)
  thickness: number; // mm
  type: 'external' | 'internal';
}

export interface VisionAnalysisResult {
  rooms: DetectedRoom[];
  walls: DetectedWall[];
  totalArea: number;
  doors: number;
  windows: number;
  confidence: number; // 0-100
  imageWidth: number;
  imageHeight: number;
  rawResponse?: string; // For debugging
  /** 'labels' when the AI readers were all busy and the rooms were read from
   *  the names and sizes printed on the plan; positions are then approximate.
   *  'manual' when nothing was scanned and the person marks the rooms. */
  source?: 'ai' | 'labels' | 'manual';
  /**
   * The main reader was busy and a faster, less exact one read the plan. On
   * 2026-11-12 the main reader was busy all morning: the same two-storey plan
   * it reads as about 92 m² came back from the backup as 62, 94 and 69 m².
   * The person is told, and such a reading is not remembered for the file.
   */
  backupReader?: boolean;
  /** Reader that produced the scan; used for comparing retries, not an accuracy claim. */
  reader?: { provider: 'gemini' | 'nvidia' | 'openrouter'; model: string };
  /** Room sizes printed on the plan, for checking the scan (planCheck.ts). */
  printed?: PrintedSizes;
  /** The whole floor area the plan prints ("area=90sqm"), when it gives one (planFacts.ts). */
  statedTotalAreaM2?: number;
  /** Where that total was read: the PDF's own text (exact) or the picture (to check). */
  statedTotalAreaSource?: 'pdf-text' | 'ocr';
  /**
   * A second, independent reading of the same plan, compared with this one
   * (planCheck.ts compareReadings). Rooms both readings size the same are
   * borne out; the rest are for the person to check against the drawing.
   */
  secondReading?: SecondReading;
  /** The plan shows a stair or an upper floor. */
  multiStorey?: boolean;
}

// ============================================
// CONFIGURATION TYPES
// ============================================

export type ProjectScope =
  | 'full_house'
  | 'substructure'
  | 'superstructure'
  | 'roofing'
  | 'finishing'
  | 'services'
  | 'exterior';

export type BrickType =
  | 'common'
  | 'farm'
  | 'semi_common'
  | 'blocks_6inch'
  | 'blocks_8inch'
  | 'face_brick';

export type CementType = 'cement_325' | 'cement_425';

export interface VisionConfig {
  /** Plan uploads only; omitted means single storey. */
  storeys?: 1 | 2;
  /** Upper floor footprint; defaults to the ground floor's gross area. */
  upperFloorAreaM2?: number;
  scope: ProjectScope | ProjectScope[]; // Can be single or multi-select
  /** The first choice sets the wall specification. Later entries are alternatives. */
  brickType: BrickType | BrickType[];
  /** The first grade sets mortar and concrete costing. Later entries are alternatives. */
  cementType: CementType | CementType[];
  includeLabor: boolean;
  wallHeight: number; // default 2.7m
  foundationDepth: number; // default 0.6m
  roofCovering?: RoofCovering;
  roofShape?: RoofShape;
  /** Inside walls one brick thick (Harare and Bulawayo council rule). */
  fullBrickInternalWalls?: boolean;
  /** The user's own labour rates by trade; missing ones use the defaults. */
  laborRates?: LaborRates;
  /**
   * Optional extras the person has ticked to include: site setup
   * (TEMPORARY_WORKS_SUGGESTIONS ids) and parts often done already or later
   * (ADD_LATER_ITEMS ids). Unticked ones are left out with their labour.
   * Undefined keeps everything, as BOQs did before 2026-10-28.
   */
  includeExtras?: string[];
  /**
   * The whole floor area from the drawing (printed on it, or typed in by the
   * person). When it is larger than the rooms add up to, the slab, roof,
   * services and labour use it: the rooms leave out the walls.
   */
  statedFloorAreaM2?: number;
  /** Urban, peri-urban or rural, from the project details: sets delivered prices. */
  locationType?: VisionLocationType;
}

export const DEFAULT_CONFIG: VisionConfig = {
  storeys: 1,
  scope: 'full_house',
  brickType: 'common',
  cementType: 'cement_325',
  includeLabor: true,
  wallHeight: 2.7,
  foundationDepth: 0.6,
  roofCovering: 'ibr_05',
  roofShape: 'hipped',
  // Optional extras start unticked: most people already have water, a toilet
  // and storage on the stand, or add the rest later (owner, 2026-10-28).
  includeExtras: [],
};

// Keep draft order. A scalar is the sole primary, including in older drafts.
export function materialChoices<T extends string>(value: T | T[], fallback: T): T[] {
  if (!Array.isArray(value)) return [value];
  return value.length ? value : [fallback];
}

export function normalizeConfigToArrays(config: VisionConfig): {
  scopes: ProjectScope[];
  brickTypes: BrickType[];
  cementTypes: CementType[];
} {
  return {
    scopes: Array.isArray(config.scope) ? config.scope : [config.scope],
    brickTypes: materialChoices(config.brickType, 'common'),
    cementTypes: materialChoices(config.cementType, 'cement_325'),
  };
}

// ============================================
// BOQ GENERATION TYPES
// ============================================

export interface GeneratedBOQItem {
  id: string;
  materialId: string;
  materialName: string;
  category: string;
  quantity: number;
  unit: string;
  unitPriceUsd: number;
  unitPriceZwg: number;
  totalUsd: number;
  totalZwg: number;
  calculationNote: string; // e.g., "External walls: 45m x 2.7m height"
  isEdited: boolean;
}

// ============================================
// WIZARD STATE TYPES
// ============================================

export type WizardStep =
  | 'upload'
  | 'analyzing'
  | 'editing'
  | 'project_info'
  | 'config'
  | 'calculating'
  | 'results';

export type VisionLocationType = 'urban' | 'peri-urban' | 'rural';

export interface ProjectInfo {
  name: string;
  location: string;
  locationType: VisionLocationType | '';
  soilType: ProjectSoilType | '';
  siteSlope: SiteSlopeType | '';
}

export interface VisionTakeoffState {
  step: WizardStep;
  uploadedFile: File | null;
  previewUrl: string | null;
  analysisResult: VisionAnalysisResult | null;
  editedRooms: DetectedRoom[];
  editedWalls: DetectedWall[];
  floorBoundary: PlanBox | null;
  verifiedTotalAreaM2: number | null;
  projectInfo: ProjectInfo;
  config: VisionConfig;
  generatedBOQ: GeneratedBOQItem[];
  error: string | null;
  isProcessing: boolean;
}

export const INITIAL_STATE: VisionTakeoffState = {
  step: 'upload',
  uploadedFile: null,
  previewUrl: null,
  analysisResult: null,
  editedRooms: [],
  editedWalls: [],
  floorBoundary: null,
  verifiedTotalAreaM2: null,
  projectInfo: {
    name: '',
    location: '',
    locationType: '',
    soilType: '',
    siteSlope: '',
  },
  config: DEFAULT_CONFIG,
  generatedBOQ: [],
  error: null,
  isProcessing: false,
};

export interface DetailedRoom {
  id: string;
  label: string;
  length: number;
  width: number;
  windows: number;
  doors: number;
  materialId: string;
}

// ============================================
// BRICK & MATERIAL CONSTANTS
// ============================================

export const BRICK_INFO: Record<BrickType, {
  name: string;
  materialId: string;
  bricksPerSqm: number;
  description: string;
}> = {
  common: {
    name: 'Red Common Brick',
    materialId: 'brick-common',
    bricksPerSqm: 50,
    description: 'Standard fired clay bricks, most popular in Zimbabwe',
  },
  farm: {
    name: 'Farm Brick',
    materialId: 'farm-brick',
    bricksPerSqm: 55,
    description: 'Locally made bricks, budget-friendly option',
  },
  semi_common: {
    name: 'Semi-Common Brick',
    // 'brick-semi' does not exist in materials.ts, so getBestPrice returned
    // undefined and getMaterialPrice fell back to $0 — a semi-common wall came
    // out free. farm-brick is what the price aliases already map "semi common
    // bricks" onto, so it is the id that actually resolves to a price.
    materialId: 'farm-brick',
    bricksPerSqm: 50,
    description: 'Higher quality fired bricks for exposed work',
  },
  blocks_6inch: {
    name: '6" Cement Block',
    materialId: 'block-6inch',
    bricksPerSqm: 12.5,
    description: '150mm hollow concrete blocks, faster construction',
  },
  blocks_8inch: {
    name: '8" Cement Block',
    materialId: 'block-8inch',
    bricksPerSqm: 10,
    description: '200mm hollow blocks for external walls, best insulation',
  },
  face_brick: {
    name: 'Face Brick',
    materialId: 'brick-face-red',
    bricksPerSqm: 48,
    description: 'Decorative face bricks, no plastering needed',
  },
};


export const CEMENT_INFO: Record<CementType, {
  name: string;
  materialId: string;
  bagsPerM3Mortar: number;
  description: string;
}> = {
  cement_325: {
    name: 'Standard Cement 32.5N',
    materialId: 'cement-325',
    bagsPerM3Mortar: 4.5,
    description: 'General building (economy mortar profile)',
  },
  cement_425: {
    name: 'Rapid Cement 42.5R',
    materialId: 'cement-425',
    bagsPerM3Mortar: 5,
    description: 'High strength (standard mortar profile)',
  },
};

/** Shared by the plan review and PDF. Some work has a fixed specification
 * even when the user chooses a different primary for walls or concrete. */
export function planMaterialSummary(config: Pick<VisionConfig, 'brickType' | 'cementType' | 'includeExtras'> & {
  scope: string | string[];
}) {
  const [brick, ...otherBricks] = materialChoices(config.brickType, 'common');
  const [cement, ...otherCements] = materialChoices(config.cementType, 'cement_325');
  const scopes = Array.isArray(config.scope) ? config.scope : [config.scope];
  const includes = (stage: ProjectScope) => scopes.includes('full_house') || scopes.includes(stage);
  const foundations = includes('substructure');
  const walls = includes('superstructure');
  const paving = includes('exterior') && (config.includeExtras?.includes('paving') ?? true);
  const usesCementGrade = foundations || walls || paving;
  const rows: { label: string; value: string }[] = [];
  if (walls || (foundations && brick !== 'face_brick')) {
    rows.push({ label: 'Wall material priced', value: BRICK_INFO[brick].name });
  }
  if (brick === 'face_brick' && (walls || foundations)) {
    const uses = [foundations && 'Foundations', walls && 'Backing and inside walls'].filter(Boolean);
    rows.push({ label: uses.join(' / '), value: BRICK_INFO.common.name });
  }
  if (otherBricks.length && (walls || foundations)) {
    rows.push({ label: 'Wall alternatives (not priced separately)', value: otherBricks.map(id => BRICK_INFO[id].name).join(', ') });
  }
  if (usesCementGrade) {
    rows.push({ label: 'Cement priced for mortar and concrete', value: CEMENT_INFO[cement].name });
  }
  if (includes('finishing')) {
    rows.push({ label: 'Plaster and floor screed', value: CEMENT_INFO.cement_325.name });
  }
  if (otherCements.length && usesCementGrade) {
    rows.push({ label: 'Cement alternative (not priced separately)', value: otherCements.map(id => CEMENT_INFO[id].name).join(', ') });
  }
  return rows;
}

export const SCOPE_INFO: Record<ProjectScope, {
  name: string;
  description: string;
  milestones: string[];
}> = {
  full_house: {
    name: 'Full House',
    description: 'Complete construction from foundation to finishing',
    milestones: ['substructure', 'superstructure', 'roofing', 'finishing', 'services', 'exterior'],
  },
  substructure: {
    name: 'Site Preparation & Foundation',
    description: 'Foundation, DPC, and walls to window level',
    milestones: ['substructure'],
  },
  superstructure: {
    name: 'Structural Walls & Frame',
    description: 'Walls from window level to roof plate',
    milestones: ['superstructure'],
  },
  roofing: {
    name: 'Roofing',
    description: 'Roof structure, sheets, and accessories',
    milestones: ['roofing'],
  },
  finishing: {
    name: 'Interior & Finishing',
    description: 'Plastering, painting, tiling, doors and windows',
    milestones: ['finishing'],
  },
  services: {
    name: 'Plumbing & Electrical',
    description: 'Water supply, drainage, sanitaryware and wiring',
    milestones: ['services'],
  },
  exterior: {
    name: 'External Work',
    description: 'Boundary walls, gates, and outdoor work',
    milestones: ['exterior'],
  },
};
