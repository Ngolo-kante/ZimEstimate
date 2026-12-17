'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useCurrency } from '@/components/ui/CurrencyToggle';
import {
    getLatestWeeklyPrices,
    getLatestProjectNotification,
    createProjectNotification,
} from '@/lib/services/projects';
import type { Project, BOQItem } from '@/lib/database.types';
import {
    savePriceUpdates,
    findPriceUpdates,
    latestPriceUpdateAt as newestPriceUpdateAt,
    parseAcknowledgedAt,
    priceUpdateAckKey as ackKeyFor,
    priceUpdatePreview as previewPriceUpdates,
    type PriceUpdateBatch,
} from '@/lib/projects/priceUpdates';

/**
 * New average prices for the project's BOQ lines: checking for them, telling
 * the owner once a day, and applying or ignoring them.
 */
export function usePriceUpdates({
    projectId,
    project,
    setProject,
    items,
    setItems,
    profileId,
}: {
    projectId: string;
    project: Project | null;
    setProject: (update: (prev: Project | null) => Project | null) => void;
    items: BOQItem[];
    setItems: (items: BOQItem[]) => void;
    profileId: string | undefined;
}) {
    const { success, error: showError } = useToast();
    const { exchangeRate } = useCurrency();

    const [offer, setOffer] = useState<(PriceUpdateBatch & { projectId: string; saving: boolean }) | null>(null);
    if (offer && offer.projectId !== projectId) setOffer(null);
    const batch = project?.id === projectId && offer?.projectId === projectId ? offer : null;
    const pauseChecks = Boolean(batch?.saving || batch?.retry);
    const priceUpdateAckKey = ackKeyFor(projectId);
    // A new identity on every visit also invalidates late results on A → B → A.
    const session = useRef<{ projectId: string; busy: boolean; notified: boolean; revision: number } | null>(null);

    useLayoutEffect(() => {
        session.current = { projectId, busy: false, notified: false, revision: 0 };
        return () => {
            session.current = null;
        };
    }, [projectId]);

    const acknowledge = (date: Date | null) => {
        if (!date || Number.isNaN(date.getTime())) return;
        try {
            localStorage.setItem(priceUpdateAckKey, date.toISOString());
        } catch {
            // Storage is optional. The saved BOQ remains the source of truth.
        }
    };

    useEffect(() => {
        if (project?.id !== projectId || !items.length || pauseChecks) return;
        const current = session.current;
        if (!current) return;
        const revision = current.revision;
        let cancelled = false;

        const check = async () => {
            const codes = Array.from(new Set(items.map(item => item.material_id).filter(Boolean)));
            const result = await getLatestWeeklyPrices(codes).catch(() => null);
            if (cancelled || current !== session.current || revision !== current.revision || !result || result.error) return;

            let acknowledgedAt = null;
            try {
                acknowledgedAt = parseAcknowledgedAt(localStorage.getItem(priceUpdateAckKey));
            } catch {
                // Compare with saved rates even when storage is blocked.
            }
            const remaining = findPriceUpdates(items, result.prices, acknowledgedAt);
            setOffer(remaining.length ? { projectId, remaining, latest: newestPriceUpdateAt(remaining), saving: false } : null);
        };
        void check();
        return () => { cancelled = true; };
    }, [project?.id, projectId, items, priceUpdateAckKey, pauseChecks]);

    useEffect(() => {
        if (!project || !batch || batch.retry || !profileId || project.owner_id !== profileId) return;
        const current = session.current;
        if (!current || current.notified) return;
        const revision = current.revision;
        current.notified = true;
        const notify = async () => {
            const { notification } = await getLatestProjectNotification(project.id, profileId, 'price_update');
            if (current !== session.current || current.revision !== revision) return;
            if (notification && new Date(notification.created_at).toDateString() === new Date().toDateString()) return;

            await createProjectNotification({
                project_id: project.id,
                user_id: profileId,
                type: 'price_update',
                title: 'Material prices updated',
                message: `New average prices available for ${previewPriceUpdates(batch.remaining)}. Review and update your BOQ averages.`,
            });
        };

        void notify().catch(() => { current.notified = false; });
    }, [batch, project, profileId]);

    const handleApplyPriceUpdates = async () => {
        const current = session.current;
        if (!current || !batch || batch.saving || current.busy || current.projectId !== projectId) return;
        current.busy = true;
        current.revision++;
        setOffer({ ...batch, saving: true });

        try {
            const result = await savePriceUpdates(projectId, items, batch, exchangeRate, () => current === session.current);
            if (!result || current !== session.current) return;
            setItems(result.items);
            if (result.totals) {
                setProject(prev => prev?.id === projectId ? { ...prev, ...result.totals } : prev);
            }
            if (result.pending) {
                setOffer({ ...result.pending, projectId, saving: false });
                showError(result.pending.remaining.length ? 'Some prices still need attention' : 'Could not confirm the project total');
                return;
            }
            acknowledge(batch.latest);
            setOffer(null);
            success('Average prices updated');
        } finally {
            current.busy = false;
        }
    };

    const handleIgnorePriceUpdates = () => {
        const current = session.current;
        // Also after a failed retry: a line that keeps failing must not trap the card.
        if (!current || !batch || batch.saving || current.busy || current.projectId !== projectId) return;
        current.revision++;
        acknowledge(batch.latest);
        setOffer(null);
    };

    return {
        priceUpdates: batch?.remaining ?? [],
        priceUpdatePreview: { names: previewPriceUpdates(batch?.remaining ?? []), retry: batch?.retry },
        isPriceUpdateLoading: Boolean(batch?.saving),
        handleApplyPriceUpdates,
        handleIgnorePriceUpdates,
    };
}
