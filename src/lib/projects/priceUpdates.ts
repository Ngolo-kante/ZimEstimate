// ─── Price updates for a project's BOQ ───────────────────────────────────────
// The project workspace compares each line's average price with the latest
// weekly price and offers to apply the difference.

import type { BOQItem, Project } from '@/lib/database.types';
import { getBOQItems, getProject, updateBOQItem, updateProject } from '@/lib/services/projects';

export type PriceUpdate = {
    itemId: string;
    materialId: string;
    materialName: string;
    currentPriceUsd: number;
    newPriceUsd: number;
    deltaPercent: number;
    lastUpdated: string;
};

export type LatestPrices = Record<string, { priceUsd: number; lastUpdated: string; sourceUrl?: string | null }>;

/** localStorage key holding when the owner last applied or ignored price updates. */
export const priceUpdateAckKey = (projectId: string) => `boq_price_update_ack_${projectId}`;

/** The stored acknowledgement as a date; nothing, or anything unreadable, is null. */
export function parseAcknowledgedAt(stored: string | null): Date | null {
    if (!stored) return null;
    const parsed = new Date(stored);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * One update per BOQ line whose latest price differs by a cent or more from
 * the line's average price, skipping prices no newer than the acknowledgement.
 * A line priced at zero gets a 0% change rather than an infinite one.
 */
export function findPriceUpdates(items: BOQItem[], prices: LatestPrices, acknowledgedAt: Date | null): PriceUpdate[] {
    const updates: PriceUpdate[] = [];

    items.forEach((item) => {
        const latest = prices[item.material_id];
        if (!latest) return;
        const latestDate = new Date(latest.lastUpdated);
        if (acknowledgedAt && latestDate <= acknowledgedAt) return;

        const currentPrice = Number(item.unit_price_usd) || 0;
        const nextPrice = Number(latest.priceUsd);
        if (Math.abs(nextPrice - currentPrice) < 0.01) return;

        const deltaPercent = currentPrice > 0 ? ((nextPrice - currentPrice) / currentPrice) * 100 : 0;
        updates.push({
            itemId: item.id,
            materialId: item.material_id,
            materialName: item.material_name,
            currentPriceUsd: currentPrice,
            newPriceUsd: nextPrice,
            deltaPercent,
            lastUpdated: latest.lastUpdated,
        });
    });

    return updates;
}

/** "Cement, Sand, Paint +2 more": the first three material names. */
export function priceUpdatePreview(updates: PriceUpdate[]): string {
    if (updates.length === 0) return '';
    const names = [...new Set(updates.map((update) => update.materialName))];
    const suffix = names.length > 3 ? ` +${names.length - 3} more` : '';
    return `${names.slice(0, 3).join(', ')}${suffix}`;
}

/** The newest price date among the updates, or null when there are none. */
export function latestPriceUpdateAt(updates: PriceUpdate[]): Date | null {
    if (updates.length === 0) return null;
    return updates.reduce((latest, update) => {
        const updateDate = new Date(update.lastUpdated);
        if (!latest) return updateDate;
        return updateDate > latest ? updateDate : latest;
    }, null as Date | null);
}

/** The lines with the new average prices in place (USD, and ZWG at the given rate). */
export function applyPriceUpdatesToItems(items: BOQItem[], updates: PriceUpdate[], exchangeRate: number): BOQItem[] {
    const updatesById = new Map<string, PriceUpdate>();
    updates.forEach((update) => updatesById.set(update.itemId, update));
    return items.map((item) => {
        const update = updatesById.get(item.id);
        if (!update) return item;
        return {
            ...item,
            unit_price_usd: update.newPriceUsd,
            unit_price_zwg: update.newPriceUsd * exchangeRate,
        };
    });
}

/** Quantity × average price over every line. */
export const estimateFromPrices = (items: BOQItem[]): number =>
    items.reduce((sum, item) => {
        const qty = Number(item.quantity) || 0;
        const priceUsd = Number(item.unit_price_usd) || 0;
        return sum + qty * priceUsd;
    }, 0);

export type PriceUpdateBatch = {
    remaining: PriceUpdate[];
    // Keep the original watermark even if the newest line succeeds first.
    latest: Date | null;
    retry?: {
        exchangeRate: number;
        totalPending: boolean;
        verify: 'lines' | 'total' | null;
    };
};

type Totals = Pick<Project, 'total_usd' | 'total_zwg'>;
type SaveResult = {
    items: BOQItem[];
    totals: Totals | null;
    pending: PriceUpdateBatch | null;
};

// The saved money columns can round to cents.
function matchesAmount(saved: number, requested: number) {
    return saved != null && (Number(saved) === requested ||
        Number(saved) === Math.round((requested + Number.EPSILON) * 100) / 100);
}

function matchesPrice(row: BOQItem, update: PriceUpdate, rate: number) {
    return matchesAmount(row.unit_price_usd, update.newPriceUsd)
        && matchesAmount(row.unit_price_zwg, update.newPriceUsd * rate);
}

function outstandingPrices(rows: BOQItem[], updates: PriceUpdate[], rate: number) {
    const byId = new Map(rows.map(row => [row.id, row]));
    return updates.flatMap(update => {
        const row = byId.get(update.itemId);
        if (!row) return [update];
        if (matchesPrice(row, update, rate)) return [];
        const currentPriceUsd = Number(row.unit_price_usd);
        const deltaPercent = currentPriceUsd > 0 ? ((update.newPriceUsd - currentPriceUsd) / currentPriceUsd) * 100 : 0;
        return [{ ...update, currentPriceUsd, deltaPercent }];
    });
}

function matchesTotal(row: Totals, target: Totals) {
    return matchesAmount(row.total_usd, target.total_usd) && matchesAmount(row.total_zwg, target.total_zwg);
}

async function readLines(projectId: string, expected: BOQItem[]) {
    const result = await getBOQItems(projectId).catch(() => null);
    if (!result || result.error) return null;
    const ids = new Set(result.items.map(item => item.id));
    // Never calculate a smaller total from a missing or incomplete response.
    if (result.items.some(item => item.project_id !== projectId) || expected.some(item => !ids.has(item.id))) return null;
    return result.items;
}

async function readTotal(projectId: string) {
    const result = await getProject(projectId).catch(() => null);
    return result && !result.error && result.project?.id === projectId ? result.project : null;
}

/** Confirm the lines first. A lost response can mean the write already landed. */
export async function savePriceUpdates(
    projectId: string,
    items: BOQItem[],
    batch: PriceUpdateBatch,
    exchangeRate: number,
    isCurrent: () => boolean,
): Promise<SaveResult | null> {
    const rate = batch.retry?.exchangeRate ?? exchangeRate;
    let rows = items;
    // If verification itself failed, read before retrying any ambiguous write.
    if (batch.retry?.verify === 'lines') {
        const saved = await readLines(projectId, items);
        if (!saved) return { items, totals: null, pending: batch };
        rows = saved;
    }
    if (!isCurrent()) return null;
    let remaining = outstandingPrices(rows, batch.remaining, rate);
    const pending = (totalPending: boolean, verify: 'lines' | 'total' | null): PriceUpdateBatch => ({
        remaining, latest: batch.latest, retry: { exchangeRate: rate, totalPending, verify },
    });

    const writes = await Promise.allSettled(remaining.map(async update => {
        const { item, error } = await updateBOQItem(update.itemId, {
            unit_price_usd: update.newPriceUsd,
            unit_price_zwg: update.newPriceUsd * rate,
        });
        if (error || !item || item.id !== update.itemId || item.project_id !== projectId) return null;
        return item;
    }));
    if (!isCurrent()) return null;
    const confirmed = new Map<string, BOQItem>();
    for (const write of writes) {
        if (write.status === 'fulfilled' && write.value) confirmed.set(write.value.id, write.value);
    }
    if (confirmed.size) rows = rows.map(row => confirmed.get(row.id) ?? row);
    remaining = outstandingPrices(rows, batch.remaining, rate);
    if (remaining.length) {
        const saved = await readLines(projectId, rows);
        if (!isCurrent()) return null;
        if (!saved) return { items: rows, totals: null, pending: pending(true, 'lines') };
        rows = saved;
        remaining = outstandingPrices(rows, batch.remaining, rate);
        const noChange = remaining.length === batch.remaining.length && estimateFromPrices(rows) === estimateFromPrices(items);
        if (noChange && !batch.retry?.totalPending) {
            return { items: rows, totals: null, pending: pending(false, null) };
        }
    }

    const usd = estimateFromPrices(rows);
    const target = { total_usd: usd, total_zwg: usd * rate };
    let project = batch.retry?.verify === 'total' ? await readTotal(projectId) : null;
    if (!isCurrent()) return null;
    if (batch.retry?.verify === 'total' && !project) {
        return { items: rows, totals: null, pending: pending(true, 'total') };
    }
    if (!project || !matchesTotal(project, target)) {
        const result = await updateProject(projectId, target).catch(() => null);
        if (!isCurrent()) return null;
        project = result && !result.error && result.project?.id === projectId && matchesTotal(result.project, target)
            ? result.project : await readTotal(projectId);
    }
    const saved = project && matchesTotal(project, target);
    return {
        items: rows,
        totals: project && { total_usd: project.total_usd, total_zwg: project.total_zwg },
        pending: saved && !remaining.length ? null : pending(!saved, project ? null : 'total'),
    };
}
