import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    applyPriceUpdatesToItems,
    estimateFromPrices,
    findPriceUpdates,
    latestPriceUpdateAt,
    parseAcknowledgedAt,
    priceUpdateAckKey,
    priceUpdatePreview,
    savePriceUpdates,
    type PriceUpdateBatch,
    type PriceUpdate,
} from './priceUpdates';
import { boqItem } from './testItems';
import { getBOQItems, getProject, updateBOQItem, updateProject } from '@/lib/services/projects';
import type { Project } from '@/lib/database.types';

vi.mock('@/lib/services/projects', () => ({
    getBOQItems: vi.fn(), getProject: vi.fn(), updateBOQItem: vi.fn(), updateProject: vi.fn(),
}));

const update = (overrides: Partial<PriceUpdate> = {}): PriceUpdate => ({
    itemId: 'a', materialId: 'cement-325', materialName: 'Cement', currentPriceUsd: 10, newPriceUsd: 11,
    deltaPercent: 10, lastUpdated: '2026-11-07T06:00:00.000Z', ...overrides,
});

describe('storage keys', () => {
    it('names one key per project', () => {
        expect(priceUpdateAckKey('p1')).toBe('boq_price_update_ack_p1');
    });
});

describe('reading the acknowledgement', () => {
    it('reads a stored date', () => {
        expect(parseAcknowledgedAt('2026-11-07T06:00:00.000Z')?.toISOString()).toBe('2026-11-07T06:00:00.000Z');
    });

    it('treats nothing or junk as never acknowledged', () => {
        expect(parseAcknowledgedAt(null)).toBeNull();
        expect(parseAcknowledgedAt('')).toBeNull();
        expect(parseAcknowledgedAt('not a date')).toBeNull();
    });
});

describe('finding price updates', () => {
    const prices = { 'cement-325': { priceUsd: 12.5, lastUpdated: '2026-11-07T06:00:00.000Z' } };

    it('offers the new price with the change in percent', () => {
        const item = boqItem({ id: 'a', unit_price_usd: 10 });
        expect(findPriceUpdates([item], prices, null)).toEqual([{
            itemId: 'a', materialId: 'cement-325', materialName: 'Standard Cement 32.5N',
            currentPriceUsd: 10, newPriceUsd: 12.5, deltaPercent: 25, lastUpdated: '2026-11-07T06:00:00.000Z',
        }]);
    });

    it('ignores lines without a latest price, and changes under a cent', () => {
        expect(findPriceUpdates([boqItem({ material_id: 'paint-pva' })], prices, null)).toEqual([]);
        expect(findPriceUpdates([boqItem({ unit_price_usd: 12.495 })], prices, null)).toEqual([]);
    });

    it('skips prices no newer than the acknowledgement, the same moment included', () => {
        const item = boqItem({ unit_price_usd: 10 });
        expect(findPriceUpdates([item], prices, new Date('2026-11-07T06:00:00.000Z'))).toEqual([]);
        expect(findPriceUpdates([item], prices, new Date('2026-11-07T05:59:59.000Z'))).toHaveLength(1);
    });

    it('gives a 0% change for a line priced at zero', () => {
        expect(findPriceUpdates([boqItem({ unit_price_usd: 0 })], prices, null)[0].deltaPercent).toBe(0);
    });

    it('updates every affected line but names the material only once in the banner', () => {
        const lines = [boqItem({ category: 'substructure' }), boqItem({ category: 'superstructure' })];
        const updates = findPriceUpdates(lines, prices, null);
        expect(updates.map((u) => u.materialName)).toEqual(['Standard Cement 32.5N', 'Standard Cement 32.5N']);
        expect(priceUpdatePreview(updates)).toBe('Standard Cement 32.5N');
    });
});

describe('the preview line', () => {
    it('is empty with no updates', () => {
        expect(priceUpdatePreview([])).toBe('');
    });

    it('names up to three materials and counts the rest', () => {
        const names = ['A', 'B', 'C', 'D', 'E'].map((materialName) => update({ materialName }));
        expect(priceUpdatePreview(names.slice(0, 3))).toBe('A, B, C');
        expect(priceUpdatePreview([...names, ...names])).toBe('A, B, C +2 more');
    });
});

describe('the newest update date', () => {
    it('is null with no updates', () => {
        expect(latestPriceUpdateAt([])).toBeNull();
    });

    it('picks the newest date', () => {
        const at = latestPriceUpdateAt([
            update({ lastUpdated: '2026-11-01T00:00:00.000Z' }),
            update({ lastUpdated: '2026-11-07T00:00:00.000Z' }),
            update({ lastUpdated: '2026-11-03T00:00:00.000Z' }),
        ]);
        expect(at?.toISOString()).toBe('2026-11-07T00:00:00.000Z');
    });

    it('keeps an unreadable first date, because nothing compares greater than it', () => {
        const at = latestPriceUpdateAt([update({ lastUpdated: 'junk' }), update({ lastUpdated: '2026-11-07T00:00:00.000Z' })]);
        expect(Number.isNaN(at?.getTime())).toBe(true);
    });
});

describe('applying updates', () => {
    it('sets USD and ZWG prices on the updated lines only', () => {
        const a = boqItem({ id: 'a', unit_price_usd: 10, quantity: 2 });
        const b = boqItem({ id: 'b', unit_price_usd: 4, quantity: 3 });
        const next = applyPriceUpdatesToItems([a, b], [update({ itemId: 'a', newPriceUsd: 12 })], 26.9);
        expect(next[0]).toMatchObject({ unit_price_usd: 12, unit_price_zwg: 12 * 26.9 });
        expect(next[1]).toBe(b);
        expect(estimateFromPrices(next)).toBe(36);
    });

    it('leaves stored line totals alone (the estimate is worked out from prices)', () => {
        const a = boqItem({ id: 'a', unit_price_usd: 10, quantity: 2, total_usd: 20 });
        expect(applyPriceUpdatesToItems([a], [update({ itemId: 'a', newPriceUsd: 12 })], 1)[0].total_usd).toBe(20);
    });
});

describe('saving a weekly price batch', () => {
    const id = 'project-1';
    const items = ['a', 'b', 'c', 'unchanged'].map(id => boqItem({ id, quantity: 1 }));
    const remaining = ['a', 'b', 'c'].map((itemId, i) => update({
        itemId, newPriceUsd: 11 + i, deltaPercent: 10 * (i + 1), lastUpdated: `2026-11-0${i + 1}T00:00:00Z`,
    }));
    const batch = { remaining, latest: latestPriceUpdateAt(remaining) };
    const confirmed = applyPriceUpdatesToItems(items, remaining, 27);
    const failure = new Error('Connection lost');
    const projectAt = (usd: number) => ({ id, total_usd: usd, total_zwg: usd * 27 }) as Project;
    const save = (rows = items, offer: PriceUpdateBatch = batch, rate = 27) =>
        savePriceUpdates(id, rows, offer, rate, () => true);

    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(updateBOQItem).mockImplementation(async (id, patch) => ({
            item: { ...items.find(item => item.id === id)!, ...patch }, error: null,
        }));
        vi.mocked(updateProject).mockImplementation(async (_, patch) => ({
            project: projectAt(patch.total_usd!), error: null,
        }));
        vi.mocked(getBOQItems).mockResolvedValue({ items, error: null });
        vi.mocked(getProject).mockResolvedValue({ project: projectAt(40), error: null });
    });

    it('keeps returned errors outstanding, recalculates from saved rows and retries only the missed line', async () => {
        vi.mocked(updateBOQItem).mockResolvedValueOnce({ item: null, error: failure });
        const saved = [items[0], ...confirmed.slice(1)];
        vi.mocked(getBOQItems).mockResolvedValue({ items: saved, error: null });
        const first = await save();
        expect(first?.items).toEqual(saved);
        expect(first?.pending?.remaining).toEqual([remaining[0]]);
        expect(first?.pending?.latest).toEqual(batch.latest);
        expect(first?.pending?.retry?.totalPending).toBe(false);
        expect(updateProject).toHaveBeenCalledWith(id, { total_usd: 45, total_zwg: 1215 });

        const retry = await save(first!.items, first!.pending!, 30);
        expect(updateBOQItem).toHaveBeenLastCalledWith('a', { unit_price_usd: 11, unit_price_zwg: 297 });
        expect(vi.mocked(updateBOQItem).mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c', 'a']);
        expect(retry).toMatchObject({ items: confirmed, totals: { total_usd: 46, total_zwg: 1242 }, pending: null });
    });

    it('waits for every write and reconciles rejected and errored responses that actually saved', async () => {
        const last = Promise.withResolvers<Awaited<ReturnType<typeof updateBOQItem>>>();
        vi.mocked(updateBOQItem).mockRejectedValueOnce(failure)
            .mockResolvedValueOnce({ item: null, error: failure })
            .mockReturnValueOnce(last.promise);
        vi.mocked(getBOQItems).mockResolvedValue({ items: confirmed, error: null });
        const saving = save();
        await Promise.resolve();
        expect(getBOQItems).not.toHaveBeenCalled();
        last.resolve({ item: confirmed[2], error: null });
        expect(await saving).toMatchObject({ pending: null, items: confirmed });
        expect(getBOQItems).toHaveBeenCalledExactlyOnceWith(id);
        expect(updateProject).toHaveBeenCalledExactlyOnceWith(id, { total_usd: 46, total_zwg: 1242 });
    });

    it('keeps all lines and leaves the project alone if nothing saved', async () => {
        vi.mocked(updateBOQItem).mockRejectedValue(failure);
        expect(await save()).toMatchObject({ items, pending: { remaining }, totals: null });
        expect(updateProject).not.toHaveBeenCalled();
    });

    it('checks both currencies and shows the saved rate even if another device changed it', async () => {
        vi.mocked(updateBOQItem).mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
        const saved = [{ ...confirmed[0], unit_price_zwg: 270 }, { ...items[1], unit_price_usd: 9 }, ...confirmed.slice(2)];
        vi.mocked(getBOQItems).mockResolvedValue({ items: saved, error: null });
        const result = await save();
        expect(result?.items).toEqual(saved);
        expect(result?.pending?.remaining.map(u => u.currentPriceUsd)).toEqual([11, 9]);
        expect(result?.totals?.total_usd).toBe(43);
    });

    it('retains confirmed responses when verification fails, then reads before sending anything again', async () => {
        vi.mocked(updateBOQItem).mockRejectedValueOnce(failure);
        vi.mocked(getBOQItems).mockRejectedValueOnce(failure)
            .mockResolvedValueOnce({ items: [], error: failure })
            .mockResolvedValueOnce({ items: confirmed, error: null });
        const first = await save();
        expect(first?.items).toEqual([items[0], ...confirmed.slice(1)]);
        expect(first?.pending?.retry?.verify).toBe('lines');
        const offline = await save(first!.items, first!.pending!);
        expect(offline?.pending).toEqual(first?.pending);
        expect(updateProject).not.toHaveBeenCalled();
        expect(await save(offline!.items, offline!.pending!)).toMatchObject({ pending: null, items: confirmed });
        expect(updateBOQItem).toHaveBeenCalledTimes(3);
        expect(updateProject).toHaveBeenCalledTimes(1);
    });

    it('retries just the total when all lines saved but the project returned an error', async () => {
        vi.mocked(updateProject).mockResolvedValueOnce({ project: null, error: failure });
        const first = await save();
        expect(first).toMatchObject({
            items: confirmed, totals: { total_usd: 40 },
            pending: { remaining: [], retry: { totalPending: true }, latest: batch.latest },
        });
        expect(await save(first!.items, first!.pending!)).toMatchObject({ pending: null, totals: { total_usd: 46 } });
        expect(updateBOQItem).toHaveBeenCalledTimes(3);
        expect(updateProject).toHaveBeenCalledTimes(2);
    });

    it('checks a rejected total against the saved project before retrying it', async () => {
        vi.mocked(updateProject).mockRejectedValueOnce(failure);
        vi.mocked(getProject).mockRejectedValueOnce(failure).mockResolvedValueOnce({ project: projectAt(46), error: null });
        const first = await save();
        expect(first?.pending?.retry?.verify).toBe('total');
        expect(await save(first!.items, first!.pending!)).toMatchObject({ pending: null, totals: { total_usd: 46 } });
        expect(updateBOQItem).toHaveBeenCalledTimes(3);
        expect(updateProject).toHaveBeenCalledTimes(1);
    });

    it('uses the actual rounded line price and verifies a lost total response at stored precision', async () => {
        const line = { ...items[0], quantity: 2 };
        const rounded = { ...line, unit_price_usd: 11.12, unit_price_zwg: 300.35 };
        vi.mocked(updateBOQItem).mockResolvedValueOnce({ item: rounded, error: null });
        vi.mocked(updateProject).mockRejectedValueOnce(failure);
        vi.mocked(getProject).mockResolvedValueOnce({ project: projectAt(22.24), error: null });
        const result = await save([line], { ...batch, remaining: [update({ newPriceUsd: 11.124 })] });
        expect(result).toMatchObject({ pending: null, items: [rounded], totals: { total_usd: 22.24 } });
        expect(updateProject).toHaveBeenCalledExactlyOnceWith(id, { total_usd: 22.24, total_zwg: 22.24 * 27 });
    });

    it('does not write a total after the user switches project', async () => {
        let active = true;
        const saving = savePriceUpdates(id, items, batch, 27, () => active);
        active = false;
        expect(await saving).toBeNull();
        expect(updateProject).not.toHaveBeenCalled();
    });
});
