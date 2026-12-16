'use client';

import BudgetFitExplorer from './BudgetFitExplorer';
import { fencingBudgetFit, pavingBudgetFit } from '@/lib/quick-projects/budgetFitConfigs';
import type { Answers, BOQItem, LaborConfig } from '@/lib/quick-projects/engine/types';

/**
 * The fencing or paving tab of the Budget Estimator. Its own module, so the
 * fencing and paving calculators load only when one of those tabs is opened,
 * not with every house-budget visit from an ad.
 */
export default function BudgetFitTab({
  mode,
  initialBudget,
  initialVariant,
  onSave,
}: {
  mode: 'fencing' | 'paving';
  initialBudget?: string;
  initialVariant?: string | null;
  onSave: (items: BOQItem[], answers: Answers, labor: LaborConfig, inputs: { budget: string; variant: string }) => Promise<void>;
}) {
  return (
    <BudgetFitExplorer
      config={mode === 'fencing' ? fencingBudgetFit : pavingBudgetFit}
      initialBudget={initialBudget}
      initialVariant={initialVariant}
      onSave={onSave}
    />
  );
}
