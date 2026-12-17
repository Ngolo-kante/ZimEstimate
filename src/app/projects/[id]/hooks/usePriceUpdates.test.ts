import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@/lib/database.types';
import { boqItem } from '@/lib/projects/testItems';
import { getLatestWeeklyPrices, getProject, updateBOQItem, updateProject } from '@/lib/services/projects';
import { usePriceUpdates } from './usePriceUpdates';

// Run the hook in Node, preserving state, refs and effect cleanups across renders.
const hooks = vi.hoisted(() => {
    const slots: unknown[] = [];
    let index = 0;
    function effect(run: () => void | (() => void), deps: unknown[]) {
        const i = index++;
        const prev = slots[i] as { deps: unknown[]; cleanup?: () => void } | undefined;
        if (prev && deps.every((dep, j) => Object.is(dep, prev.deps[j]))) return;
        prev?.cleanup?.();
        slots[i] = { deps, cleanup: run() };
    }
    return {
        reset: () => { slots.length = 0; },
        render: () => { index = 0; },
        react: {
            useEffect: effect,
            useLayoutEffect: effect,
            useRef: (current: unknown) => slots[index++] ??= { current },
            useState: (initial: unknown) => {
                const i = index++;
                if (!(i in slots)) slots[i] = initial;
                return [slots[i], (next: unknown) => { slots[i] = next; }];
            },
        },
    };
});
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react', () => hooks.react);
vi.mock('@/components/ui/Toast', () => ({ useToast: () => toast }));
vi.mock('@/components/ui/CurrencyToggle', () => ({ useCurrency: () => ({ exchangeRate: 27 }) }));
vi.mock('@/lib/services/projects', () => ({
    getLatestWeeklyPrices: vi.fn(), updateBOQItem: vi.fn(), updateProject: vi.fn(), getProject: vi.fn(),
}));

const project = { id: 'project-1', total_usd: 100, total_zwg: 2700 } as Project;
const items = [boqItem()];
const saved = { ...items[0], unit_price_usd: 11, unit_price_zwg: 297 };
const lastUpdated = '2026-11-07T06:00:00.000Z';
const weekly = { prices: { 'cement-325': { priceUsd: 11, lastUpdated } }, error: null };
const storage = { getItem: vi.fn(), setItem: vi.fn() };
const setItems = vi.fn();
const setProject = vi.fn();
function PriceUpdatesHarness(id = project.id) {
    hooks.render();
    return usePriceUpdates({ projectId: id, project: { ...project, id }, items, setItems, setProject, profileId: undefined });
}
async function offer() {
    PriceUpdatesHarness();
    await Promise.resolve();
    await Promise.resolve();
    return PriceUpdatesHarness();
}

beforeEach(() => {
    hooks.reset();
    vi.resetAllMocks();
    vi.stubGlobal('localStorage', storage);
    vi.mocked(getLatestWeeklyPrices).mockResolvedValue(weekly);
    vi.mocked(updateBOQItem).mockResolvedValue({ item: saved, error: null });
    vi.mocked(updateProject).mockResolvedValue({ project: { ...project, total_usd: 110, total_zwg: 2970 }, error: null });
    vi.mocked(getProject).mockResolvedValue({ project, error: null });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('project price actions', () => {
    it('guards repeat taps and ignores while busy, even with storage disabled', async () => {
        storage.getItem.mockImplementation(() => { throw new Error('Blocked'); });
        storage.setItem.mockImplementation(() => { throw new Error('Blocked'); });
        const actions = await offer();
        const first = actions.handleApplyPriceUpdates();
        actions.handleIgnorePriceUpdates();
        await Promise.all([first, actions.handleApplyPriceUpdates()]);
        expect(updateBOQItem).toHaveBeenCalledTimes(1);
        expect(updateProject).toHaveBeenCalledTimes(1);
        expect(storage.setItem).toHaveBeenCalledTimes(1);
        expect(toast.success).toHaveBeenCalledTimes(1);
        expect(toast.error).not.toHaveBeenCalled();
        expect(PriceUpdatesHarness().priceUpdates).toEqual([]);
    });

    it('keeps the total retry visible with zero lines and acknowledges only after retry', async () => {
        vi.mocked(updateProject).mockResolvedValueOnce({ project: null, error: new Error('Failed') });
        await (await offer()).handleApplyPriceUpdates();
        const retry = PriceUpdatesHarness();
        expect(retry.priceUpdates).toEqual([]);
        expect(retry.priceUpdatePreview.retry?.totalPending).toBe(true);
        expect(setItems).toHaveBeenCalledWith([saved]);
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        await retry.handleApplyPriceUpdates();
        expect(storage.setItem).toHaveBeenCalledExactlyOnceWith('boq_price_update_ack_project-1', lastUpdated);
        expect(toast.success).toHaveBeenCalledTimes(1);
        expect(updateBOQItem).toHaveBeenCalledTimes(1);
        expect(PriceUpdatesHarness().priceUpdatePreview.retry).toBeUndefined();
    });

    it('lets the owner dismiss a retry that keeps failing', async () => {
        vi.mocked(updateProject).mockResolvedValue({ project: null, error: new Error('Failed') });
        await (await offer()).handleApplyPriceUpdates();
        PriceUpdatesHarness().handleIgnorePriceUpdates();
        expect(storage.setItem).toHaveBeenCalledExactlyOnceWith('boq_price_update_ack_project-1', lastUpdated);
        expect(PriceUpdatesHarness().priceUpdatePreview.retry).toBeUndefined();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('discards a late save even after switching away and back', async () => {
        const saving = (await offer()).handleApplyPriceUpdates();
        PriceUpdatesHarness('project-2');
        expect(PriceUpdatesHarness().isPriceUpdateLoading).toBe(false);
        await saving;
        expect(setItems).not.toHaveBeenCalled();
        expect(setProject).not.toHaveBeenCalled();
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });
});
