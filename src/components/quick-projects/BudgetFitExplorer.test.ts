import { describe, expect, it } from 'vitest';
import { startingVariant } from './BudgetFitExplorer';
import { fencingBudgetFit, pavingBudgetFit } from '@/lib/quick-projects/budgetFitConfigs';

describe('variant restored after sign-in', () => {
  it('keeps a variant the tab offers', () => {
    expect(startingVariant(fencingBudgetFit, 'brick')).toBe('brick');
    expect(startingVariant(pavingBudgetFit, 'cobble')).toBe('cobble');
  });

  it.each([null, undefined, '', 'brick-ish', 'interlock'])('falls back to the first fencing option for %s', (wanted) => {
    expect(startingVariant(fencingBudgetFit, wanted)).toBe('precast');
  });

  it('does not carry a fence type over to paving', () => {
    expect(startingVariant(pavingBudgetFit, 'palisade')).toBe('interlock');
  });
});
