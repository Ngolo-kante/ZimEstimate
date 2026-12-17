import { projectItems, restoreScanRates, type ReviewItem, type ScanCurrency } from '@/lib/quotes/scanCurrency';
import { createProject, saveProjectWithItems } from '@/lib/services/projects';

export interface ScanReview {
  projectName: string;
  projectLocation: string;
  items: ReviewItem[];
  currency: ScanCurrency;
}

export interface ScanAttempt {
  // Signed-in scans can retry in memory without browser storage.
  returnId?: string;
  ownerId: string;
  projectId: string | null;
}

interface PendingScan {
  id: string;
  createdAt: number;
  ownerId: string | null;
  projectId: string | null;
  review: ScanReview;
}

const PREFIX = 'zimestimate_boq_scan_pending_save:';
const LIFETIME = 30 * 60 * 1000;
const validId = (id: string) => /^[a-f0-9]{32}$/.test(id);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function validItem(item: unknown): item is ReviewItem {
  return record(item) && text(item.description) && text(item.unit) && amount(item.quantity)
    && amount(item.confidence) && item.confidence <= 100
    && (item.note === undefined || typeof item.note === 'string')
    && (item.originalUnitPrice === null || amount(item.originalUnitPrice))
    && (item.enteredUsd === undefined || item.enteredUsd === null || amount(item.enteredUsd));
}

// Rebuild the review from approved fields only. Files, previews and legacy
// unitPriceUsd values must never travel with the sign-in draft.
function readReview(value: unknown): ScanReview | null {
  if (!record(value)) return null;
  const { projectName, projectLocation, items, currency } = value;
  if (typeof projectName !== 'string' || typeof projectLocation !== 'string'
    || !Array.isArray(items) || !items.length || !items.every(validItem)
    || !record(currency) || !(currency.label === null || text(currency.label))
    || typeof currency.uncertain !== 'boolean' || typeof currency.useScannedUsd !== 'boolean') return null;

  const restored = restoreScanRates({
    items, currency: { label: currency.label, uncertain: currency.uncertain, useScannedUsd: currency.useScannedUsd },
  });
  if (!restored.resume) return null;
  return { projectName, projectLocation, items: restored.items, currency: restored.currency };
}

function checkedReview(review: ScanReview) {
  const checked = readReview(review);
  if (!checked) throw new Error('Check each description, unit, quantity and USD rate before saving.');
  return checked;
}

function readPending(id: string): PendingScan | null {
  const raw = localStorage.getItem(PREFIX + id);
  if (!raw || !validId(id)) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!record(data) || data.id !== id) return null;
  const { createdAt, ownerId, projectId } = data;
  const now = Date.now();
  if (!amount(createdAt) || createdAt > now || now - createdAt >= LIFETIME
    || (ownerId !== null && !text(ownerId))
    || (projectId !== null && (!ownerId || !text(projectId)))) return null;
  const review = readReview(data.review);
  return review && { id, createdAt, ownerId, projectId, review };
}

function persist(draft: PendingScan) {
  try {
    const key = PREFIX + draft.id;
    const raw = JSON.stringify(draft);
    localStorage.setItem(key, raw);
    return localStorage.getItem(key) === raw;
  } catch {
    return false;
  }
}

export function clearScanSave(id: string) {
  try { localStorage.removeItem(PREFIX + id); } catch { /* Storage may have been disabled. */ }
}

export function pruneScanSaves() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const id = key.slice(PREFIX.length);
      if (!readPending(id)) clearScanSave(id);
    }
  } catch { /* A new scan needs no storage. */ }
}

export function scanAuthUrl(review: ScanReview) {
  const checked = checkedReview(review);
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  if (!persist({ id, createdAt: Date.now(), ownerId: null, projectId: null, review: checked })) {
    clearScanSave(id);
    return null;
  }
  return '/auth/login?redirect=' + encodeURIComponent('/ai/boq-scanner?resume=' + id);
}

// Serialize claims and writes for the same return across tabs, including
// manual retries from a tab that opened before the project ID was known.
async function withScanLock<T>(id: string, work: () => T | Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return navigator.locks.request(PREFIX + id, work);
  return Promise.resolve().then(work);
}

export async function resumeScanSave(search: string, ownerId: string, signal?: AbortSignal) {
  const ids = new URLSearchParams(search).getAll('resume');
  if (ids.length !== 1 || !validId(ids[0]) || !text(ownerId)) return null;
  const id = ids[0];
  return withScanLock(id, () => {
    if (signal?.aborted) return null;
    const draft = readPending(id);
    if (!draft) {
      clearScanSave(id);
      return null;
    }
    if (draft.ownerId && draft.ownerId !== ownerId) return null;
    // Only the first verified claim can trigger a write without another tap.
    const autoSave = !draft.ownerId && persist({ ...draft, ownerId });
    const attempt: ScanAttempt = { returnId: id, ownerId, projectId: draft.projectId };
    return { review: draft.review, attempt, autoSave };
  });
}

export async function writeScanSave(
  review: ScanReview,
  attempt: ScanAttempt,
  currentOwner: () => string | undefined,
  checkpoint: (attempt: ScanAttempt) => void,
) {
  const { ownerId, returnId } = attempt;
  const checkOwner = () => {
    if (!ownerId || currentOwner() !== ownerId) throw new Error('Sign in with the account that started this save.');
  };

  async function write() {
    checkOwner();
    const checked = checkedReview(review);
    let projectId = attempt.projectId;
    let draft: PendingScan | null = null;
    if (returnId) {
      draft = readPending(returnId);
      if (!draft) {
        clearScanSave(returnId);
        throw new Error('This save expired or finished in another tab. Check Projects before starting again.');
      }
      if (draft.ownerId && draft.ownerId !== ownerId) throw new Error('This save belongs to another account.');
      if (projectId && draft.projectId !== projectId) throw new Error('The saved project changed. Check Projects before retrying.');
      projectId = draft.projectId ?? projectId;
      const needsClaim = !draft.ownerId;
      draft = { ...draft, review: checked, ownerId, projectId };
      if (needsClaim && !persist(draft)) throw new Error('Allow browser storage and retry. Keep this review open.');
    }

    const name = checked.projectName.trim() || 'Scanned BOQ';
    const location = checked.projectLocation;
    if (!projectId) {
      const { project, error } = await createProject({
        name, location, scope: 'entire_house', labor_preference: 'materials_only',
      });
      if (error || !project || !text(project.id)) throw error || new Error('Could not confirm creation. Check Projects before retrying.');
      if (project.owner_id !== ownerId) throw new Error('Your account changed. Check Projects before retrying.');
      projectId = project.id;
    }

    // Remember the ID before sending rows, even if storage filled up after creation.
    if (draft && !persist({ ...draft, projectId })) {
      clearScanSave(draft.id);
      checkpoint({ ownerId, projectId });
    } else {
      checkpoint({ ...attempt, projectId });
    }
    checkOwner();
    const { project, error } = await saveProjectWithItems(
      projectId, { name, location: location || null, status: 'draft' }, projectItems(checked.items, checked.currency),
    );
    if (error || project?.id !== projectId || project.owner_id !== ownerId) {
      throw error || new Error('Could not confirm the BOQ was saved.');
    }
    if (returnId) clearScanSave(returnId);
    return projectId;
  }

  return returnId ? withScanLock(returnId, write) : write();
}
