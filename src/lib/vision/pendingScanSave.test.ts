import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanCurrency } from '@/lib/quotes/scanCurrency';
import {
  clearScanSave, pruneScanSaves, resumeScanSave, scanAuthUrl, writeScanSave,
  type ScanAttempt, type ScanReview,
} from './pendingScanSave';

const { create, save } = vi.hoisted(() => ({ create: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/services/projects', () => ({ createProject: create, saveProjectWithItems: save }));

const records = new Map<string, string>();
const storage = {
  get length() { return records.size; },
  key: (i: number) => [...records.keys()][i] ?? null,
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, raw: string) => { records.set(key, raw); },
  removeItem: (key: string) => { records.delete(key); },
};
const alice = () => 'alice';
const project = { id: 'project-1', owner_id: alice() };
const review: ScanReview = {
  projectName: 'Edited house', projectLocation: 'Ruwa',
  currency: scanCurrency({ currency: 'ZWG', currencyUncertain: true }),
  items: [
    { description: 'Edited cement', quantity: 4, unit: 'bags', originalUnitPrice: 300, enteredUsd: 12.25, confidence: 100 },
    { description: 'Sand', quantity: 2, unit: 'cubes', originalUnitPrice: 90, confidence: 52, note: 'Smudged' },
    { description: 'Bricks', quantity: 75, unit: 'each', originalUnitPrice: 5, enteredUsd: null, confidence: 100 },
  ],
};

function start(data = review) {
  const url = new URL(scanAuthUrl(data)!, 'https://example.test');
  const path = url.searchParams.get('redirect')!;
  expect(path).toMatch(/^\/ai\/boq-scanner\?resume=[a-f0-9]{32}$/);
  return path.slice(path.indexOf('?'));
}

beforeEach(() => {
  records.clear();
  vi.stubGlobal('localStorage', storage);
  create.mockReset().mockResolvedValue({ project, error: null });
  save.mockReset().mockResolvedValue({ project, error: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('scanned BOQ sign-in returns', () => {
  it.each([false, true])('keeps review edits and flags with USD confirmation %s, without storing the photo', async useScannedUsd => {
    const edited = { ...review, currency: { ...review.currency, useScannedUsd } };
    const extra = { ...edited, file: 'secret.jpg', previewUrl: 'blob:secret',
      items: edited.items.map(row => ({ ...row, photo: 'secret' })) };
    const query = start(extra);
    expect([...records.values()][0]).not.toContain('secret');
    const restored = (await resumeScanSave(query, alice()))!;
    expect(restored.review).toEqual(edited);
    expect(restored.autoSave).toBe(true);
    await writeScanSave(restored.review, restored.attempt, alice, vi.fn());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Edited house', location: 'Ruwa' }));
    expect(save.mock.calls[0][2]).toMatchObject([
      { material_name: 'Edited cement', quantity: 4, unit_price_usd: 12.25 },
      { unit_price_usd: useScannedUsd ? 90 : 0 },
      { unit_price_usd: 0, notes: 'Add from your quote' },
    ]);
    expect(records.size).toBe(0);
    expect(await resumeScanSave(query, alice())).toBeNull();
  });

  it('does not offer a redirect if storage throws, loses the record or cannot read it back', () => {
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw Error('quota'); }).mockImplementationOnce(() => {});
    expect(scanAuthUrl(review)).toBeNull();
    expect(scanAuthUrl(review)).toBeNull();
    vi.spyOn(storage, 'getItem').mockImplementationOnce(() => { throw Error('blocked'); });
    expect(scanAuthUrl(review)).toBeNull();
    expect(records.size).toBe(0);
  });

  it('ignores unrelated visits, ambiguous IDs, old unkeyed data and cancelled callbacks', async () => {
    storage.setItem('zimestimate_boq_scan_pending_save', JSON.stringify(review));
    const query = start();
    const before = new Map(records);
    for (const search of ['', '?resume=bad', '?resume=' + 'a'.repeat(32), query + '&resume=other']) {
      expect(await resumeScanSave(search, alice())).toBeNull();
    }
    expect(await resumeScanSave(query, '')).toBeNull();
    expect(await resumeScanSave(query, alice(), AbortSignal.abort())).toBeNull();
    expect(records).toEqual(before);
    expect(create).not.toHaveBeenCalled();
  });

  it('isolates two scans and permits only one automatic save across repeated callbacks', async () => {
    const first = start();
    const other = start({ ...review, projectName: 'Other tab' });
    const results = await Promise.all([alice(), alice(), 'bob'].map(owner => resumeScanSave(first, owner)));
    expect(results.map(result => result?.autoSave)).toEqual([true, false, undefined]);
    expect((await resumeScanSave(other, 'bob'))?.review.projectName).toBe('Other tab');
    expect(await resumeScanSave(first, 'bob')).toBeNull();
    await writeScanSave(review, results[0]!.attempt, alice, vi.fn());
    await expect(writeScanSave(review, results[1]!.attempt, alice, vi.fn())).rejects.toThrow(/finished/);
    expect(create).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(records.size).toBe(1);
  });

  it('rejects malformed records before claiming them or trusting currency fields', async () => {
    const query = start();
    const key = storage.key(0)!;
    const data = JSON.parse(storage.getItem(key)!);
    const invalidReviews = [
      { projectName: 4 }, { projectLocation: null }, { items: [] }, { items: [null] },
      { currency: undefined }, { currency: { ...review.currency, useScannedUsd: 'false' } },
      { currency: { ...review.currency, uncertain: null } },
      ...[{ quantity: -1 }, { description: {} }, { unit: '' }, { confidence: 101 }, { note: [] },
        { enteredUsd: '9' }, { originalUnitPrice: undefined, unitPriceUsd: 300 },
      ].map(patch => ({ items: [{ ...review.items[0], ...patch }] })),
    ];
    for (const raw of [
      '{', 'null', JSON.stringify({ ...data, id: 'other' }), JSON.stringify({ ...data, createdAt: Date.now() + 60000 }),
      JSON.stringify({ ...data, projectId: 'unowned' }), JSON.stringify({ ...data, ownerId: {} }),
      ...invalidReviews.map(patch => JSON.stringify({ ...data, review: { ...review, ...patch } })),
    ]) {
      storage.setItem(key, raw);
      expect(await resumeScanSave(query, alice())).toBeNull();
      expect(records.size).toBe(0);
    }
  });

  it('keeps the review but never creates until the claim can be recorded', async () => {
    const query = start();
    vi.spyOn(storage, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    const resumed = (await resumeScanSave(query, alice()))!;
    expect(resumed).toMatchObject({ autoSave: false, review });
    await expect(writeScanSave(review, resumed.attempt, alice, vi.fn())).rejects.toThrow(/storage/);
    expect(create).not.toHaveBeenCalled();
  });

  it('prunes abandoned scans after 30 minutes and clears discarded returns individually', async () => {
    vi.useFakeTimers();
    const expired = start();
    start();
    vi.advanceTimersByTime(30 * 60 * 1000);
    const fresh = start();
    expect(await resumeScanSave(expired, alice())).toBeNull();
    pruneScanSaves();
    expect(records.size).toBe(1);
    const resumed = (await resumeScanSave(fresh, alice()))!;
    clearScanSave(resumed.attempt.returnId!);
    expect(await resumeScanSave(fresh, alice())).toBeNull();
    expect(records.size).toBe(0);
  });
});

describe('scanned BOQ write recovery', () => {
  it('serializes simultaneous writes from two tabs with the same return link', async () => {
    const query = start();
    const first = (await resumeScanSave(query, alice()))!;
    const second = (await resumeScanSave(query, alice()))!;
    const writes = await Promise.allSettled([first, second].map(tab =>
      writeScanSave(tab.review, tab.attempt, alice, vi.fn()),
    ));
    expect(writes.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(create).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(records.size).toBe(0);
  });

  it('retries an already signed-in scan without needing browser storage', async () => {
    vi.stubGlobal('localStorage', undefined);
    let attempt: ScanAttempt = { ownerId: alice(), projectId: null };
    save.mockRejectedValueOnce(Error('offline'));
    await expect(writeScanSave(review, attempt, alice, next => { attempt = next; })).rejects.toThrow('offline');
    await writeScanSave(review, attempt, alice, vi.fn());
    expect(create).toHaveBeenCalledTimes(1);
    expect(save.mock.calls.map(([id]) => id)).toEqual([project.id, project.id]);
  });

  it('reopens an editable review after a failed item write and retries the same ID even from an older tab', async () => {
    const query = start();
    const first = (await resumeScanSave(query, alice()))!;
    const older = (await resumeScanSave(query, alice()))!;
    save.mockResolvedValueOnce({ error: Error('offline'), project: null });
    await expect(writeScanSave(review, first.attempt, alice, vi.fn())).rejects.toThrow('offline');
    const retry = (await resumeScanSave(query, alice()))!;
    expect(retry).toMatchObject({ review, autoSave: false, attempt: { projectId: project.id } });
    await expect(writeScanSave(review, retry.attempt, () => 'bob', vi.fn())).rejects.toThrow(/account/);
    const edited = { ...retry.review, projectName: 'Updated', projectLocation: 'Harare', items: retry.review.items.slice(1) };
    await writeScanSave(edited, older.attempt, alice, vi.fn());
    expect(create).toHaveBeenCalledTimes(1);
    expect(save.mock.calls.map(([id]) => id)).toEqual([project.id, project.id]);
    expect(save.mock.calls[1][1]).toMatchObject({ name: 'Updated', location: 'Harare' });
    expect(save.mock.calls[1][2]).toHaveLength(2);
    expect(records.size).toBe(0);
  });

  it('keeps the ID in memory if storage fails after creation and the request rejects', async () => {
    const query = start();
    let { attempt } = (await resumeScanSave(query, alice()))!;
    create.mockImplementationOnce(async () => {
      vi.spyOn(storage, 'setItem').mockImplementation(() => { throw Error('full'); });
      return { project };
    });
    save.mockRejectedValueOnce(Error('network'));
    await expect(writeScanSave(review, attempt, alice, next => { attempt = next; })).rejects.toThrow('network');
    expect(attempt.projectId).toBe(project.id);
    await writeScanSave(review, attempt, alice, vi.fn());
    expect(create).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(await resumeScanSave(query, alice())).toBeNull();
  });

  it('does not automatically retry a failed create on reload', async () => {
    const query = start();
    const resumed = (await resumeScanSave(query, alice()))!;
    create.mockRejectedValueOnce(Error('offline'));
    await expect(writeScanSave(review, resumed.attempt, alice, vi.fn())).rejects.toThrow('offline');
    expect(await resumeScanSave(query, alice())).toMatchObject({ autoSave: false, review });
    expect(save).not.toHaveBeenCalled();
  });

  it('stops if the account changes during creation or the project belongs to another owner', async () => {
    const attempt: ScanAttempt = { ownerId: alice(), projectId: null };
    let owner = alice();
    create.mockImplementationOnce(async () => { owner = 'bob'; return { project }; });
    const checkpoint = vi.fn();
    await expect(writeScanSave(review, attempt, () => owner, checkpoint)).rejects.toThrow(/account/);
    expect(checkpoint).toHaveBeenCalledWith({ ...attempt, projectId: project.id });
    create.mockResolvedValueOnce({ project: { ...project, owner_id: 'bob' } });
    await expect(writeScanSave(review, attempt, alice, vi.fn())).rejects.toThrow(/account/);
    expect(save).not.toHaveBeenCalled();
  });
});
