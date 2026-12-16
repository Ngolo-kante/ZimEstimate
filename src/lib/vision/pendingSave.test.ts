import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateBOQ, pricedPlanAreas } from '@/lib/calculations';
import { DEFAULT_CONFIG, INITIAL_STATE, type DetectedRoom, type VisionConfig } from './types';
import {
  clearVisionSave, newVisionSave, persistVisionSave, pruneVisionSaves,
  resumeVisionSave, visionAuthUrl, writeVisionSave, type PendingVisionSave,
} from './pendingSave';

const records = new Map<string, string>();
const storage = {
  get length() { return records.size; },
  key: (i: number) => [...records.keys()][i] ?? null,
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, raw: string) => { records.set(key, raw); },
  removeItem: (key: string) => { records.delete(key); },
};

function estimate() {
  const editedRooms: DetectedRoom[] = [{
    id: 'kitchen', name: 'Kitchen', dimensions: { length: 8, width: 10 }, area: 80,
    position: { x: 0, y: 0, width: 80, height: 70 }, wallType: 'internal', isEdited: true,
  }];
  const config: VisionConfig = {
    ...DEFAULT_CONFIG, storeys: 2, statedFloorAreaM2: 90, upperFloorAreaM2: 70, locationType: 'rural',
  };
  const projectInfo = { ...INITIAL_STATE.projectInfo, name: 'Private house', location: 'Ruwa', locationType: 'rural' as const };
  const generatedBOQ = generateBOQ(editedRooms, [], config);
  const first = generatedBOQ[0];
  generatedBOQ[0] = {
    ...first, materialName: 'Edited line', isEdited: true, quantity: 3,
    totalUsd: first.unitPriceUsd * 3, totalZwg: first.unitPriceZwg * 3,
  };
  generatedBOQ.splice(1, 1);
  return newVisionSave({ projectInfo, config, editedRooms, generatedBOQ });
}

const search = (draft: PendingVisionSave) => `?resume=${draft.id}`;
const create = () => Promise.resolve({ id: 'project-1', owner_id: 'alice' });

beforeEach(() => {
  records.clear();
  vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('interrupted plan saves', () => {
  it.each(['/auth/login', '/auth/signup'] as const)('sends only the opaque return ID to %s', route => {
    const draft = estimate();
    expect(draft.id).toMatch(/^[0-9a-f]{32}$/);
    expect(visionAuthUrl(route, draft)).toBe(`${route}?redirect=${encodeURIComponent('/ai/vision-takeoff' + search(draft))}`);
    expect(records.size).toBe(1);
  });

  it('keeps a plan whose scan left a room unmeasured', async () => {
    const draft = estimate();
    draft.results.editedRooms.push({
      id: 'store', name: 'Store', dimensions: { length: 0, width: 0 }, area: 0,
      position: { x: 0, y: 0, width: 0, height: 0 }, wallType: 'internal', isEdited: false,
    });
    expect(visionAuthUrl('/auth/login', draft)).not.toBeNull();
    expect((await resumeVisionSave(search(draft), 'alice'))?.autoSave).toBe(true);
  });

  it('stays on results when storage throws or silently drops the write', () => {
    const draft = estimate();
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw Error('quota'); }).mockImplementationOnce(() => {});
    expect(visionAuthUrl('/auth/login', draft)).toBeNull();
    expect(visionAuthUrl('/auth/signup', draft)).toBeNull();
    expect(records.size).toBe(0);
  });

  it('leaves abandoned sign-ins alone and claims only the matching record once', async () => {
    const draft = estimate();
    const other = estimate();
    persistVisionSave(draft);
    persistVisionSave(other);
    const before = new Map(records);
    for (const query of ['', search(estimate()), '?resume=bad', search(draft) + '&resume=' + other.id]) {
      expect(await resumeVisionSave(query, 'alice')).toBeNull();
    }
    expect(await resumeVisionSave(search(draft), '')).toBeNull();
    expect(await resumeVisionSave(search(draft), 'alice', AbortSignal.abort())).toBeNull();
    expect(records).toEqual(before);
    const returns = await Promise.all([1, 2].map(() => resumeVisionSave(search(draft), 'alice')));
    expect(returns.map(result => result?.autoSave)).toEqual([true, false]);
    expect(await resumeVisionSave(search(draft), 'bob')).toBeNull();
    expect((await resumeVisionSave(search(other), 'bob'))?.autoSave).toBe(true);
  });

  it('rejects malformed, mismatched and incomplete data before restoring', async () => {
    const draft = estimate();
    persistVisionSave(draft);
    const key = storage.key(0)!;
    const { config, generatedBOQ, editedRooms, projectInfo } = draft.results;
    const broken = [
      { config: { ...config, scope: ['bad'] } },
      { config: { ...config, statedFloorAreaM2: '90' } },
      { projectInfo: { ...projectInfo, name: {} } },
      { editedRooms: [{ ...editedRooms[0], dimensions: null }] },
      { generatedBOQ: [] },
      { generatedBOQ: [{ ...generatedBOQ[0], quantity: -1 }] },
      { generatedBOQ: [{ ...generatedBOQ[0], calculationNote: null }] },
      { generatedBOQ: [{ ...generatedBOQ[0], category: '__proto__' }] },
    ];
    for (const raw of [
      '{', 'null', JSON.stringify(estimate()), JSON.stringify({ ...draft, projectId: 'unowned' }),
      ...broken.map(patch => JSON.stringify({ ...draft, results: { ...draft.results, ...patch } })),
    ]) {
      storage.setItem(key, raw);
      expect(await resumeVisionSave(search(draft), 'alice')).toBeNull();
    }
  });

  it('does not auto-save if it cannot record the claim', async () => {
    const draft = estimate();
    persistVisionSave(draft);
    vi.spyOn(storage, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    const resumed = await resumeVisionSave(search(draft), 'alice');
    expect(resumed).toEqual({ draft, autoSave: false });
    const make = vi.fn(create);
    await expect(writeVisionSave(draft, 'alice', make, vi.fn(), vi.fn())).rejects.toThrow(/storage/);
    expect(make).not.toHaveBeenCalled();
  });

  it('recovers a failed creation for a manual retry', async () => {
    const draft = estimate();
    persistVisionSave(draft);
    const claimed = await resumeVisionSave(search(draft), 'alice');
    const save = vi.fn();
    await expect(writeVisionSave(claimed!.draft, 'alice', async () => { throw Error('offline'); }, save, vi.fn()))
      .rejects.toThrow('offline');
    expect(save).not.toHaveBeenCalled();
    expect(await resumeVisionSave(search(draft), 'alice')).toEqual({ ...claimed, autoSave: false });
  });

  it('checkpoints before writing items, then refreshes with the edited lines and priced area intact', async () => {
    const draft = estimate();
    persistVisionSave(draft);
    const claimed = await resumeVisionSave(search(draft), 'alice');
    const make = vi.fn(create);
    const fail = vi.fn();
    const save = vi.fn(async (id: string) => {
      expect(id).toBe('project-1');
      const during = await resumeVisionSave(search(draft), 'alice');
      expect(during?.draft.projectId).toBe(id);
      throw Error('item write failed');
    });
    await expect(writeVisionSave(claimed!.draft, 'alice', make, save, fail)).rejects.toThrow('item write failed');
    const restored = await resumeVisionSave(search(draft), 'alice');
    expect(restored?.autoSave).toBe(false);
    const retry = restored!.draft;
    expect(fail).toHaveBeenCalledWith(retry, true);
    expect(retry.results).toEqual(draft.results);
    expect(pricedPlanAreas(retry.results.editedRooms, retry.results.config)).toEqual({ rooms: 80, ground: 90, upper: 70, gross: 160 });
    await expect(writeVisionSave(retry, 'bob', make, save, fail)).rejects.toThrow(/account/);
    expect(save).toHaveBeenCalledTimes(1);
    const finish = vi.fn().mockResolvedValue('saved');
    await expect(writeVisionSave(retry, 'alice', make, finish, fail)).resolves.toBe('saved');
    expect(finish).toHaveBeenCalledWith('project-1');
    expect(make).toHaveBeenCalledTimes(1);
    expect(records.size).toBe(0);
  });

  it('checks for a newly recorded ID when retrying from an older tab', async () => {
    const older = { ...estimate(), ownerId: 'alice' };
    persistVisionSave({ ...older, projectId: 'project-1' });
    const make = vi.fn(create);
    const finish = vi.fn();
    await writeVisionSave(older, 'alice', make, finish, vi.fn());
    expect(make).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith('project-1');
  });

  it('never attaches the lines to a project returned for a different account', async () => {
    const draft = { ...estimate(), ownerId: 'bob' };
    const finish = vi.fn();
    await expect(writeVisionSave(draft, 'bob', create, finish, vi.fn())).rejects.toThrow(/account/);
    expect(finish).not.toHaveBeenCalled();
  });

  it('keeps the ID for an in-page retry if storage becomes unavailable after creation', async () => {
    const draft = { ...estimate(), ownerId: 'alice' };
    const make = vi.fn(create);
    const fail = vi.fn();
    vi.spyOn(storage, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    await expect(writeVisionSave(draft, 'alice', make, vi.fn().mockRejectedValue(Error('offline')), fail)).rejects.toThrow('offline');
    expect(fail).toHaveBeenCalledWith({ ...draft, projectId: 'project-1' }, false);
    await writeVisionSave(fail.mock.calls[0][0], 'alice', make, vi.fn(), fail);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('clears only discarded or expired records, including abandoned sign-ins', async () => {
    vi.useFakeTimers();
    const abandoned = estimate();
    const expired = estimate();
    persistVisionSave(abandoned);
    persistVisionSave(expired);
    vi.advanceTimersByTime(30 * 60 * 1000);
    const fresh = estimate();
    persistVisionSave(fresh);
    expect(await resumeVisionSave(search(expired), 'alice')).toBeNull();
    pruneVisionSaves();
    expect(records.size).toBe(1);
    clearVisionSave(fresh.id);
    expect(records.size).toBe(0);
  });
});
