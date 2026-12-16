import { sanitizeAuthRedirect } from '@/lib/authRedirect';
import { stageOfLaborCategory } from '@/lib/calculations/laborSubstages';
import { ROOF_COVERINGS, ROOF_SHAPES } from '@/lib/calculations/roofingOptions';
import { PROJECT_SITE_SLOPES, PROJECT_SOIL_TYPES } from '@/lib/database.types';
import { BRICK_INFO, CEMENT_INFO, SCOPE_INFO, type VisionTakeoffState } from './types';

type Results = Pick<VisionTakeoffState, 'projectInfo' | 'config' | 'editedRooms' | 'generatedBOQ'>;

export interface PendingVisionSave {
  id: string;
  createdAt: number;
  // Only an unclaimed sign-in return can start a save automatically.
  ownerId: string | null;
  projectId: string | null;
  results: Results;
}

const PREFIX = 'zimestimate_vision_pending_save:';
const LIFETIME = 30 * 60 * 1000;
const validId = (id: string) => /^[0-9a-f]{32}$/.test(id);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const positive = (v: unknown) => amount(v) && v > 0;
const choice = (v: unknown, options: object) => text(v) && Object.hasOwn(options, v);
const selected = (v: unknown, options: object) => Array.isArray(v)
  ? v.length > 0 && v.every(value => choice(value, options))
  : choice(v, options);

function validConfig(c: unknown) {
  return record(c) && selected(c.scope, SCOPE_INFO) && selected(c.brickType, BRICK_INFO)
    && selected(c.cementType, CEMENT_INFO) && typeof c.includeLabor === 'boolean'
    && positive(c.wallHeight) && positive(c.foundationDepth)
    && (c.storeys === undefined || c.storeys === 1 || c.storeys === 2)
    && (c.statedFloorAreaM2 == null || amount(c.statedFloorAreaM2))
    && (c.upperFloorAreaM2 == null || amount(c.upperFloorAreaM2))
    && (c.roofCovering === undefined || choice(c.roofCovering, ROOF_COVERINGS))
    && (c.roofShape === undefined || choice(c.roofShape, ROOF_SHAPES))
    && (c.fullBrickInternalWalls === undefined || typeof c.fullBrickInternalWalls === 'boolean')
    && (c.locationType === undefined || (text(c.locationType) && ['urban', 'peri-urban', 'rural'].includes(c.locationType)))
    && (c.includeExtras === undefined || (Array.isArray(c.includeExtras) && c.includeExtras.every(text)))
    && (c.laborRates === undefined || (record(c.laborRates) && Object.values(c.laborRates).every(amount)));
}

function validRoom(room: unknown) {
  // A room the scan could not measure can reach results at 0 × 0 m.
  return record(room) && text(room.id) && typeof room.name === 'string' && amount(room.area)
    && record(room.dimensions) && amount(room.dimensions.width) && amount(room.dimensions.length)
    && record(room.position) && Number.isFinite(room.position.x) && Number.isFinite(room.position.y)
    && amount(room.position.width) && amount(room.position.height)
    && (room.wallType === 'internal' || room.wallType === 'external') && typeof room.isEdited === 'boolean';
}

function validLine(line: unknown) {
  return record(line) && text(line.id) && text(line.materialId) && text(line.materialName) && text(line.unit)
    && text(line.category) && line.category !== 'full_house' && (choice(line.category, SCOPE_INFO) || !!stageOfLaborCategory(line.category))
    && typeof line.calculationNote === 'string' && typeof line.isEdited === 'boolean'
    && amount(line.quantity) && amount(line.unitPriceUsd) && amount(line.unitPriceZwg)
    && amount(line.totalUsd) && amount(line.totalZwg)
    // Generated totals are rounded to cents, edited totals can be unrounded.
    && Math.abs(line.quantity * line.unitPriceUsd - line.totalUsd) < 0.01
    && Math.abs(line.quantity * line.unitPriceZwg - line.totalZwg) < 0.01;
}

function validResults(value: unknown): value is Results {
  if (!record(value)) return false;
  const { projectInfo: info, config, editedRooms, generatedBOQ } = value;
  return record(info) && text(info.name) && typeof info.location === 'string'
    && typeof info.locationType === 'string' && ['', 'urban', 'peri-urban', 'rural'].includes(info.locationType)
    && typeof info.soilType === 'string' && ['', ...PROJECT_SOIL_TYPES].includes(info.soilType)
    && typeof info.siteSlope === 'string' && ['', ...PROJECT_SITE_SLOPES].includes(info.siteSlope)
    && validConfig(config)
    && Array.isArray(editedRooms) && editedRooms.every(validRoom)
    && Array.isArray(generatedBOQ) && generatedBOQ.length > 0 && generatedBOQ.every(validLine);
}

function current(createdAt: unknown): createdAt is number {
  return amount(createdAt) && createdAt <= Date.now() && Date.now() - createdAt < LIFETIME;
}

function parse(raw: string | null, id: string): PendingVisionSave | null {
  if (!raw) return null;
  let draft: unknown;
  try { draft = JSON.parse(raw); } catch { return null; }
  if (!record(draft)) return null;
  const { createdAt, ownerId, projectId, results } = draft;
  if (draft.id !== id || !current(createdAt)
    || (ownerId !== null && !text(ownerId))
    || (projectId !== null && (!ownerId || !text(projectId)))
    || !validResults(results)) return null;
  return { id, createdAt, ownerId, projectId, results };
}

export function newVisionSave(results: Results, ownerId: string | null = null): PendingVisionSave {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  return { id, createdAt: Date.now(), ownerId, projectId: null, results };
}

export function persistVisionSave(draft: PendingVisionSave): boolean {
  try {
    const raw = JSON.stringify(draft);
    if (!validId(draft.id) || !parse(raw, draft.id)) return false;
    const key = PREFIX + draft.id;
    localStorage.setItem(key, raw);
    return localStorage.getItem(key) === raw;
  } catch {
    return false;
  }
}

export function visionAuthUrl(route: '/auth/login' | '/auth/signup', draft: PendingVisionSave) {
  const path = sanitizeAuthRedirect(`/ai/vision-takeoff?resume=${draft.id}`);
  if (!path || !persistVisionSave(draft)) return null;
  return `${route}?redirect=${encodeURIComponent(path)}`;
}

export function clearVisionSave(id: string) {
  try { localStorage.removeItem(PREFIX + id); } catch { /* Storage may have been disabled. */ }
}

// Abandoned sign-ins have no return visit on which to remove their record.
export function pruneVisionSaves() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const id = key.slice(PREFIX.length);
      if (!parse(localStorage.getItem(key), id)) clearVisionSave(id);
    }
  } catch { /* A fresh upload needs no storage. */ }
}

export async function resumeVisionSave(search: string, ownerId: string, signal?: AbortSignal) {
  const ids = new URLSearchParams(search).getAll('resume');
  if (ids.length !== 1 || !validId(ids[0]) || !ownerId) return null;
  const id = ids[0];
  // Serialize matching returns opened in two tabs where Web Locks are available.
  const claim = () => signal?.aborted ? null : claimVisionSave(id, ownerId);
  if (globalThis.navigator?.locks) return navigator.locks.request(PREFIX + id, claim);
  return Promise.resolve().then(claim);
}

function claimVisionSave(id: string, ownerId: string) {
  const draft = parse(localStorage.getItem(PREFIX + id), id);
  if (!draft) {
    clearVisionSave(id);
    return null;
  }
  if (draft.ownerId && draft.ownerId !== ownerId) return null;
  if (draft.ownerId) return { draft, autoSave: false };

  // Claim before any network work. Reloading a claimed link only reopens results.
  const claimed = { ...draft, ownerId };
  if (!persistVisionSave(claimed)) return { draft, autoSave: false };
  return { draft: claimed, autoSave: true };
}

/** Keep the project ID even if the second write or the storage checkpoint fails. */
export async function writeVisionSave<T>(
  draft: PendingVisionSave,
  ownerId: string,
  create: () => Promise<{ id: string; owner_id: string }>,
  saveItems: (projectId: string) => Promise<T>,
  onFailure: (draft: PendingVisionSave, stored: boolean) => void,
) {
  // A second tab may have opened the link before creation finished.
  let latest: PendingVisionSave | null = null;
  try { latest = parse(localStorage.getItem(PREFIX + draft.id), draft.id); } catch { /* Use the in-page copy. */ }
  if (!ownerId || (draft.ownerId && draft.ownerId !== ownerId) || (latest?.ownerId && latest.ownerId !== ownerId)) {
    throw new Error('Sign in with the account that started this save.');
  }
  const attempt = { ...draft, ownerId, projectId: draft.projectId ?? latest?.projectId ?? null };
  if (!draft.ownerId && !persistVisionSave(attempt)) {
    throw new Error('Enable browser storage and try saving again. Keep this page open or download your PDF.');
  }

  try {
    if (!attempt.projectId) {
      const project = await create();
      if (!text(project.id) || project.owner_id !== ownerId) throw new Error('Your account changed. Check your projects before trying again.');
      attempt.projectId = project.id;
    }
    persistVisionSave(attempt);
    const saved = await saveItems(attempt.projectId);
    clearVisionSave(draft.id);
    return saved;
  } catch (error) {
    onFailure(attempt, persistVisionSave(attempt));
    throw error;
  }
}
