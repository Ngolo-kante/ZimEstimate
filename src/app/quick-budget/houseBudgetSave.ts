import { createProject, saveProjectWithItems } from '@/lib/services/projects';
import type { GeneratedBOQItem } from '@/lib/vision/types';

export type HouseSaveStatus = 'idle' | 'saving' | 'retry' | 'uncertain' | 'saved';

type Estimate = {
  estimateKey: string;
  project: Parameters<typeof createProject>[0];
  items: GeneratedBOQItem[];
};

type Attempt = {
  ownerId: string;
  estimateKey: string;
  projectId?: string;
};

type Saved = Awaited<ReturnType<typeof saveProjectWithItems>>;

/** One instance per page visit. Invalidating an attempt also ignores its late responses. */
export function createHouseBudgetSave(onStatus: (status: HouseSaveStatus) => void) {
  let current: Attempt | null = null;
  let status: HouseSaveStatus = 'idle';

  function update(next: HouseSaveStatus) {
    status = next;
    onStatus(next);
  }

  function reset() {
    current = null;
    if (status !== 'idle') update('idle');
  }

  async function save(
    ownerId: string,
    estimate: Estimate,
    onSaved: (project: NonNullable<Saved['project']>, items: Saved['items']) => void,
  ) {
    if (!ownerId) return;
    if (current?.ownerId !== ownerId || current.estimateKey !== estimate.estimateKey) {
      current = { ownerId, estimateKey: estimate.estimateKey };
    } else if (status !== 'retry') {
      // Block same-tick taps, including while waiting for navigation or a Projects check.
      return;
    }

    const attempt = current;
    update('saving');
    let saved: Saved;
    try {
      if (!attempt.projectId) {
        const { project, error } = await createProject(estimate.project);
        if (current !== attempt) return;
        if (error || !project?.id?.trim() || project.owner_id !== ownerId) {
          update('uncertain');
          return;
        }
        attempt.projectId = project.id;
      }

      saved = await saveProjectWithItems(attempt.projectId, {}, estimate.items.map((item, index) => ({
        material_id: item.materialId,
        material_name: item.materialName,
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        unit_price_usd: item.unitPriceUsd,
        unit_price_zwg: item.unitPriceZwg,
        notes: item.calculationNote,
        sort_order: index,
      })));
    } catch {
      if (current === attempt) update(attempt.projectId ? 'retry' : 'uncertain');
      return;
    }

    if (current !== attempt) return;
    if (saved.error || saved.project?.id !== attempt.projectId || saved.project.owner_id !== ownerId) {
      update('retry');
      return;
    }
    update('saved');
    onSaved(saved.project, saved.items);
  }

  return { save, reset };
}
