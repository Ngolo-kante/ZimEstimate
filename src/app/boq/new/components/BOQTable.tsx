'use client';

import { isLaborCategory } from '@/lib/calculations/laborSubstages';
import { materialsBeforeLabor } from '@/lib/boqPresentation';
import { Fragment, useId, useState, useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
  Plus,
  CaretDown,
  CaretUp,
  Trash,
  ArrowCounterClockwise,
  MagnifyingGlass,
  CheckCircle,
  PencilSimple,
  ArrowsOut,
  ArrowsIn,
  Minus,
} from '@phosphor-icons/react';
import { needsQuote, quotedRate, QUOTE_PENDING, useBoqWizardStore, type BOQItem } from '@/store/boqWizardStore';
import { LineWhyButton, LineWhyPanel } from './LineWhy';

const MILESTONE_LABELS: Record<string, string> = {
  substructure: 'Substructure & Foundation',
  superstructure: 'Superstructure & Masonry',
  roofing: 'Roofing & Truss Work',
  finishing: 'Finishing & Internal Works',
  services: 'Plumbing & Electrical',
  exterior: 'Exterior & Site Works',
  labor: 'Other labour',
  project_fees: 'Professional & Statutory Fees',
};

function formatUSD(amount: number): string {
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function UnitPrice({ item, milestoneId }: { item: BOQItem; milestoneId: string }) {
  const update = useBoqWizardStore((state) => state.updateMilestoneItem);
  const pending = needsQuote(item);
  const hintId = useId();
  return (
    <div>
      <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
        <span className="md:hidden">USD / {item.unit}</span>
        <span className="hidden md:inline">$</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={pending ? '' : item.actualPriceUsd}
          onChange={(event) => {
            const { value, valueAsNumber } = event.currentTarget;
            update(milestoneId, item.id, { actualPriceUsd: value === '' ? null : valueAsNumber });
          }}
          aria-label={`Unit price USD for ${item.materialName}`}
          aria-describedby={pending ? hintId : undefined}
          className="min-h-11 w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-right text-base font-semibold tabular-nums text-[var(--color-text)] focus:border-[var(--color-estimate-action)]"
        />
      </label>
      {pending && <p id={hintId} className="mt-1 text-xs font-semibold text-[var(--color-warning-fg)]">{QUOTE_PENDING}</p>}
    </div>
  );
}

export default function BOQTable() {
  const milestonesState = useBoqWizardStore((state) => state.milestonesState);
  const projectScope = useBoqWizardStore((state) => state.projectScope);
  const selectedStages = useBoqWizardStore((state) => state.selectedStages);
  const laborType = useBoqWizardStore((state) => state.laborType);
  const {
    toggleMilestoneExpanded,
    updateMilestoneItemQuantity,
    updateMilestoneItem,
    removeMilestoneItem,
    addMilestoneItem,
  } = useBoqWizardStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterModifiedOnly, setFilterModifiedOnly] = useState(false);
  const [addingToMilestone, setAddingToMilestone] = useState<string | null>(null);
  // One explanation open at a time, so the table stays scannable.
  const [whyOpenId, setWhyOpenId] = useState<string | null>(null);

  // New Custom Item Form State
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemUnit, setNewItemUnit] = useState('each');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [isContingency, setIsContingency] = useState(false);

  // Filter visible milestones based on scope and labor options
  const visibleMilestones = useMemo(() => {
    return milestonesState.filter((milestone) => {
      if (milestone.id === 'project_fees') return true;
      if (milestone.id === 'labor') { // Legacy / hand-added labour section.
        return milestone.items.length > 0 && laborType === 'materials_labor';
      }
      if (projectScope === 'stage') {
        return selectedStages.includes(milestone.id);
      }
      return true;
    });
  }, [milestonesState, projectScope, selectedStages, laborType]);

  // Overall totals and statistics
  const { grandTotal, totalItemsCount, modifiedItemsCount, milestoneTotals } = useMemo(() => {
    let grandTotalSum = 0;
    let totalItems = 0;
    let modifiedItems = 0;
    const milestoneTotalsMap: Record<string, number> = {};

    visibleMilestones.forEach((m) => {
      let mSum = 0;
      m.items.forEach((item) => {
        const qty = item.quantity || 0;
        const lineVal = qty * item.actualPriceUsd;
        mSum += lineVal;
        totalItems += 1;
        const isModified =
          item.isOverridden ||
          (item.calculatedQuantity !== undefined && item.quantity !== item.calculatedQuantity);
        if (isModified) {
          modifiedItems += 1;
        }
      });
      milestoneTotalsMap[m.id] = mSum;
      grandTotalSum += mSum;
    });

    return {
      grandTotal: grandTotalSum,
      totalItemsCount: totalItems,
      modifiedItemsCount: modifiedItems,
      milestoneTotals: milestoneTotalsMap,
    };
  }, [visibleMilestones]);

  const allExpanded = useMemo(() => {
    return visibleMilestones.length > 0 && visibleMilestones.every((m) => m.expanded);
  }, [visibleMilestones]);

  const toggleExpandAll = () => {
    const nextState = !allExpanded;
    visibleMilestones.forEach((m) => {
      if (m.expanded !== nextState) {
        toggleMilestoneExpanded(m.id);
      }
    });
  };

  const startLine = (milestoneId: string, contingency: boolean) => {
    setAddingToMilestone(milestoneId);
    setIsContingency(contingency);
    setNewItemName(contingency ? `Contingency allowance — ${MILESTONE_LABELS[milestoneId] || milestoneId}` : '');
    setNewItemQty('1');
    setNewItemUnit(contingency ? 'lot' : 'each');
    setNewItemPrice('');
  };

  const handleAddCustomSubmit = (milestoneId: string) => {
    if (!newItemName.trim()) return;
    // Each quote is independent, even when two are added to the same stage.
    const id = `${isContingency ? 'contingency' : 'custom'}-${milestoneId}-${Date.now()}`;
    const qty = Math.max(0, parseFloat(newItemQty) || 1);
    const price = newItemPrice === '' ? null : Number(newItemPrice);
    if (price !== null && (!Number.isFinite(price) || price < 0)) return;
    const rate = quotedRate(price);

    addMilestoneItem(milestoneId, {
      id,
      materialId: id,
      materialName: newItemName.trim(),
      quantity: qty,
      calculatedQuantity: qty,
      unit: newItemUnit.trim() || 'each',
      averagePriceUsd: rate.actualPriceUsd,
      averagePriceZwg: rate.actualPriceZwg,
      ...rate,
      category: milestoneId,
    });
    setAddingToMilestone(null);
  };

  const handleRevertItem = (milestoneId: string, item: BOQItem) => {
    const targetQty = item.calculatedQuantity !== undefined ? item.calculatedQuantity : (item.quantity || 0);
    updateMilestoneItemQuantity(milestoneId, item.id, targetQty);
    updateMilestoneItem(milestoneId, item.id, { isOverridden: false });
  };

  return (
    <div className="space-y-6">
      {/* ── Summary & Control Dashboard Header ───────────────────────────────── */}
      <section className="rounded-2xl border border-[var(--color-border-light)] bg-[var(--color-surface)] p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-[var(--color-text)]">Bill of Quantities Review</h2>
              <span className="rounded-full bg-[var(--color-accent-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-accent)]">
                {totalItemsCount} Line Items
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-[var(--color-text-muted)]">
              Inspect generated materials, adjust quantities inline, and manage your project cost baseline.
            </p>
          </div>

          {/* Grand Total Hero Display */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--color-border)] bg-[var(--color-primary)] p-4 text-[var(--color-surface)] lg:min-w-[280px]">
            <div>
              <p className="text-xs uppercase tracking-wider text-[var(--color-text-muted)] font-medium">Grand Total Baseline</p>
              <p className="text-2xl font-black tracking-tight text-[var(--color-surface)]">{formatUSD(grandTotal)}</p>
            </div>
            <div className="text-right">
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--color-primary-light)] px-2 py-1 text-xs font-medium text-[var(--color-accent)]">
                <CheckCircle size={14} className="text-[var(--color-success)]" /> Calculated
              </span>
            </div>
          </div>
        </div>

        {/* Milestone Cost Distribution Progress Bar */}
        {grandTotal > 0 && (
          <div className="mt-5 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--color-text-muted)] font-medium">
              <span>Cost Allocation Breakdown</span>
              <span>{visibleMilestones.length} Active Milestones</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--color-background)] border border-[var(--color-border-light)]">
              {visibleMilestones.map((m) => {
                const sub = milestoneTotals[m.id] || 0;
                const pct = (sub / grandTotal) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={m.id}
                    style={{ width: `${pct}%` }}
                    className="h-full transition-none duration-300 first:rounded-l-full last:rounded-r-full bg-[var(--color-accent)] opacity-85 hover:opacity-100"
                    title={`${MILESTONE_LABELS[m.id] || m.id}: ${formatUSD(sub)} (${pct.toFixed(1)}%)`}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Search, Filter & Batch Controls */}
        <div className="mt-5 flex flex-col gap-3 pt-4 border-t border-[var(--color-border-light)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            {/* Search Input */}
            <div className="relative flex-1">
              <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
              <input
                type="text"
                placeholder="Search BOQ items and fees..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search line items by name or unit"
                className="min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] py-2 pl-9 pr-3 text-base text-[var(--color-text)] placeholder-[var(--color-text-secondary)] outline-none transition-none focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
              />
            </div>

            {/* Filter Modified Items Toggle */}
            <button
              type="button"
              onClick={() => setFilterModifiedOnly(!filterModifiedOnly)}
              aria-pressed={filterModifiedOnly}
              aria-label="Toggle filter for edited line items only"
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-none ${
                filterModifiedOnly
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent-bg)] text-[var(--color-accent)]'
                  : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface)]'
              }`}
            >
              <PencilSimple size={14} />
              <span>Overridden Only ({modifiedItemsCount})</span>
            </button>
          </div>

          {/* Expand/Collapse All */}
          <button
            type="button"
            onClick={toggleExpandAll}
            aria-label={allExpanded ? 'Collapse all milestones' : 'Expand all milestones'}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface)] transition-none"
          >
            {allExpanded ? <ArrowsIn size={14} /> : <ArrowsOut size={14} />}
            <span>{allExpanded ? 'Collapse All' : 'Expand All'}</span>
          </button>
        </div>
      </section>

      {/* ── Milestones List ─────────────────────────────────────────────────── */}
      <div className="space-y-4">
        {visibleMilestones.map((milestone) => {
          const subtotal = milestoneTotals[milestone.id] || 0;

          // Apply search and override filters
          const filteredItems = materialsBeforeLabor(milestone.items).filter((item) => {
            const matchesSearch =
              !searchQuery.trim() ||
              item.materialName.toLowerCase().includes(searchQuery.toLowerCase()) ||
              (item.unit && item.unit.toLowerCase().includes(searchQuery.toLowerCase()));

            const isModified =
              item.isOverridden || (item.calculatedQuantity !== undefined && item.quantity !== item.calculatedQuantity);

            const matchesModified = !filterModifiedOnly || isModified;

            return matchesSearch && matchesModified;
          });

          return (
            <section
              key={milestone.id}
              className="overflow-hidden rounded-2xl border border-[var(--color-border-light)] bg-[var(--color-surface)] shadow-sm transition-none hover:border-[var(--color-border)]"
            >
              {/* Milestone Accordion Header */}
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-light)] bg-[var(--color-background)] px-4 py-3.5 sm:px-6">
                <button
                  type="button"
                  onClick={() => toggleMilestoneExpanded(milestone.id)}
                  aria-expanded={milestone.expanded}
                  aria-controls={`milestone-panel-${milestone.id}`}
                  className="flex min-h-11 items-center gap-3 text-left font-bold text-[var(--color-text)] outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] rounded-lg p-1"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-border-light)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-2xs">
                    {milestone.expanded ? <CaretUp size={16} /> : <CaretDown size={16} />}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm sm:text-base font-bold text-[var(--color-text)]">
                        {MILESTONE_LABELS[milestone.id] || milestone.id}
                      </span>
                      <span className="rounded-full bg-[var(--color-border-light)] px-2 py-0.5 text-xs font-semibold text-[var(--color-text-muted)]">
                        {milestone.items.length} items
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <p className="text-xs uppercase tracking-wider text-[var(--color-text-muted)] font-semibold">Subtotal</p>
                    <p className="text-sm sm:text-base font-extrabold text-[var(--color-text)]">{formatUSD(subtotal)}</p>
                  </div>
                </div>
              </header>

              {/* Milestone Content Panel */}
              <AnimatePresence>
                {milestone.expanded && (
                  <div
                    id={`milestone-panel-${milestone.id}`}
                  >
                    {filteredItems.length === 0 ? (
                      <div className="p-8 text-center text-xs sm:text-sm text-[var(--color-text-muted)]">
                        {milestone.items.length === 0
                          ? 'No items generated for this milestone yet.'
                          : 'No items match your active search or filter criteria.'}
                      </div>
                    ) : (
                      <>
                        {/* Desktop Table View (md and up) */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left text-xs sm:text-sm border-collapse" aria-label={`${MILESTONE_LABELS[milestone.id] || milestone.id} Table`}>
                            <thead>
                              <tr className="border-b border-[var(--color-border-light)] bg-[var(--color-background)] text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                                <th scope="col" className="px-5 py-3">{milestone.id === 'project_fees' ? 'Fee / Description' : 'Material / Description'}</th>
                                <th scope="col" className="px-4 py-3 text-center">Quantity</th>
                                <th scope="col" className="px-4 py-3 text-left">Unit</th>
                                <th scope="col" className="px-4 py-3 text-right">Unit Price (USD)</th>
                                <th scope="col" className="px-5 py-3 text-right">Line Total (USD)</th>
                                <th scope="col" className="px-4 py-3 text-center">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--color-border-light)]">
                              {filteredItems.map((item, index) => {
                                const qty = item.quantity || 0;
                                const isFeeAllowance = milestone.id === 'project_fees' && item.materialId.startsWith('project-fee-');
                                const lineTotal = qty * item.actualPriceUsd;
                                const isModified =
                                  item.isOverridden ||
                                  (item.calculatedQuantity !== undefined && item.quantity !== item.calculatedQuantity);

                                return (
                                  <Fragment key={item.id}>
                                    {isLaborCategory(item.category) && (index === 0 || !isLaborCategory(filteredItems[index - 1].category)) && (
                                      <tr><th colSpan={7} scope="colgroup" className="px-5 py-2 text-left text-xs font-semibold text-[var(--color-text-muted)]">Labour</th></tr>
                                    )}
                                  <tr
                                    className={`transition hover:bg-[var(--color-background)] ${
                                      isModified ? 'bg-[var(--color-accent-bg)]/30' : ''
                                    }`}
                                  >
                                    {/* Material Name */}
                                    <td className="px-5 py-3 align-middle font-medium text-[var(--color-text)]">
                                      <input
                                        type="text"
                                        value={item.materialName}
                                        readOnly={isFeeAllowance}
                                        onChange={(e) =>
                                          updateMilestoneItem(milestone.id, item.id, {
                                            materialName: e.target.value,
                                            isOverridden: true,
                                          })
                                        }
                                        aria-label={`Material name for ${item.materialName}`}
                                        className="w-full rounded-md border border-transparent bg-transparent py-1 px-1.5 text-xs sm:text-sm font-semibold text-[var(--color-text)] outline-none hover:border-[var(--color-border)] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
                                      />
                                      {isModified && (
                                        <div className="mt-0.5 flex items-center gap-1 px-1 text-xs font-bold text-[var(--color-accent)]">
                                          <span>Edited</span>
                                          {item.calculatedQuantity !== undefined && (
                                            <span className="text-[var(--color-text-muted)] font-normal">
                                              (Calc: {item.calculatedQuantity})
                                            </span>
                                          )}
                                        </div>
                                      )}
                                      <LineWhyButton
                                        open={whyOpenId === item.id}
                                        onToggle={() => setWhyOpenId((id) => (id === item.id ? null : item.id))}
                                        name={item.materialName}
                                      />
                                    </td>

                                    {/* Inline Quantity Controls */}
                                    <td className="px-4 py-3 align-middle">
                                      {isFeeAllowance ? <span className="block text-center text-sm font-semibold text-[var(--color-text)]">{qty}</span> : <div className="flex items-center justify-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateMilestoneItemQuantity(
                                              milestone.id,
                                              item.id,
                                              Math.max(0, Number((qty - 1).toFixed(2)))
                                            )
                                          }
                                          aria-label={`Decrease quantity of ${item.materialName}`}
                                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] transition-none hover:bg-[var(--color-background)] focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                                        >
                                          <Minus size={12} />
                                        </button>
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          value={item.quantity ?? ''}
                                          onChange={(e) =>
                                            updateMilestoneItemQuantity(
                                              milestone.id,
                                              item.id,
                                              Math.max(0, parseFloat(e.target.value) || 0)
                                            )
                                          }
                                          aria-label={`Quantity of ${item.materialName}`}
                                          className="w-20 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] py-1 text-center text-xs sm:text-sm font-bold text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]"
                                        />
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateMilestoneItemQuantity(
                                              milestone.id,
                                              item.id,
                                              Number((qty + 1).toFixed(2))
                                            )
                                          }
                                          aria-label={`Increase quantity of ${item.materialName}`}
                                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] transition-none hover:bg-[var(--color-background)] focus-visible:ring-1 focus-visible:ring-[var(--color-accent)]"
                                        >
                                          <Plus size={12} />
                                        </button>
                                      </div>}
                                    </td>

                                    {/* Unit */}
                                    <td className="px-4 py-3 align-middle text-xs text-[var(--color-text-muted)] font-medium">
                                      {item.unit}
                                    </td>

                                    {/* Unit Price */}
                                    <td className="px-4 py-3 align-middle text-right font-medium text-[var(--color-text)]">
                                      <UnitPrice item={item} milestoneId={milestone.id} />
                                    </td>

                                    {/* Line Total */}
                                    <td className="px-5 py-3 align-middle text-right font-bold text-[var(--color-text)]">
                                      {needsQuote(item) ? '—' : formatUSD(lineTotal)}
                                    </td>

                                    {/* Action Buttons: Revert & Delete */}
                                    <td className="px-4 py-3 align-middle text-center">
                                      <div className="flex items-center justify-center gap-1.5">
                                        {isModified && !isFeeAllowance && (
                                          <button
                                            type="button"
                                            onClick={() => handleRevertItem(milestone.id, item)}
                                            title="Revert to calculated quantity"
                                            aria-label={`Revert ${item.materialName} to calculated quantity`}
                                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-accent)] hover:bg-[var(--color-accent-bg)] transition-none"
                                          >
                                            <ArrowCounterClockwise size={14} />
                                          </button>
                                        )}
                                        {!isFeeAllowance && <button
                                          type="button"
                                          onClick={() => removeMilestoneItem(milestone.id, item.id)}
                                          title="Delete line item"
                                          aria-label={`Delete ${item.materialName}`}
                                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--color-border-light)] bg-[var(--color-surface)] text-[var(--color-error)] hover:bg-[var(--color-error-bg)] transition-none"
                                        >
                                          <Trash size={14} />
                                        </button>}
                                      </div>
                                    </td>
                                  </tr>
                                  {whyOpenId === item.id && (
                                    <tr>
                                      <td colSpan={6} className="px-5 pb-3 pt-0">
                                        <LineWhyPanel item={item} stage={milestone.id} />
                                      </td>
                                    </tr>
                                  )}
                                  </Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Card List View (< md / 375px display) */}
                        <div className="block md:hidden divide-y divide-[var(--color-border-light)]">
                          {filteredItems.map((item, index) => {
                            const qty = item.quantity || 0;
                            const isFeeAllowance = milestone.id === 'project_fees' && item.materialId.startsWith('project-fee-');
                            const lineTotal = qty * item.actualPriceUsd;
                            const isModified =
                              item.isOverridden ||
                              (item.calculatedQuantity !== undefined && item.quantity !== item.calculatedQuantity);

                            return (
                              <div key={item.id} className="p-4 space-y-3 bg-[var(--color-surface)]">
                                {isLaborCategory(item.category) && (index === 0 || !isLaborCategory(filteredItems[index - 1].category)) && <h4 className="text-xs font-semibold text-[var(--color-text-muted)]">Labour</h4>}
                                <div className="[&>button]:min-h-11">
                                  <input
                                    type="text"
                                    value={item.materialName}
                                    readOnly={isFeeAllowance}
                                    onChange={(e) =>
                                      updateMilestoneItem(milestone.id, item.id, {
                                        materialName: e.target.value,
                                        isOverridden: true,
                                      })
                                    }
                                    aria-label={`Material name for ${item.materialName}`}
                                    className="min-h-11 w-full rounded-md border border-transparent bg-transparent py-0.5 text-base font-bold text-[var(--color-text)] outline-none focus:border-[var(--color-border)]"
                                  />
                                  {isModified && (
                                    <p className="mt-0.5 text-xs font-bold text-[var(--color-accent)]">
                                      Edited {item.calculatedQuantity !== undefined && `(Calc: ${item.calculatedQuantity})`}
                                    </p>
                                  )}
                                  <LineWhyButton
                                    open={whyOpenId === item.id}
                                    onToggle={() => setWhyOpenId((id) => (id === item.id ? null : item.id))}
                                    name={item.materialName}
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <UnitPrice item={item} milestoneId={milestone.id} />
                                  <div className="text-right">
                                    <p className="text-xs text-[var(--color-text-muted)]">Line total</p>
                                    <p className="text-sm font-extrabold tabular-nums text-[var(--color-text)]">{needsQuote(item) ? '—' : formatUSD(lineTotal)}</p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  <div className="flex items-center gap-1">
                                    {!isFeeAllowance && <button
                                      type="button"
                                      onClick={() =>
                                        updateMilestoneItemQuantity(
                                          milestone.id,
                                          item.id,
                                          Math.max(0, Number((qty - 1).toFixed(2)))
                                        )
                                      }
                                      aria-label={`Decrease quantity of ${item.materialName}`}
                                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-text)]"
                                    >
                                      <Minus size={12} />
                                    </button>}
                                    {isFeeAllowance ? <span className="w-16 text-center text-xs font-bold text-[var(--color-text)]">{qty}</span> : <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={item.quantity ?? ''}
                                      onChange={(e) =>
                                        updateMilestoneItemQuantity(
                                          milestone.id,
                                          item.id,
                                          Math.max(0, parseFloat(e.target.value) || 0)
                                        )
                                      }
                                      aria-label={`Quantity of ${item.materialName}`}
                                      className="min-h-11 w-16 rounded-lg border border-[var(--color-border)] py-1 text-center text-base font-bold text-[var(--color-text)] outline-none"
                                    />}
                                    {!isFeeAllowance && <button
                                      type="button"
                                      onClick={() =>
                                        updateMilestoneItemQuantity(
                                          milestone.id,
                                          item.id,
                                          Number((qty + 1).toFixed(2))
                                        )
                                      }
                                      aria-label={`Increase quantity of ${item.materialName}`}
                                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-text)]"
                                    >
                                      <Plus size={12} />
                                    </button>}
                                    <span className="ml-1 text-xs text-[var(--color-text-muted)] font-semibold">{item.unit}</span>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    {isModified && !isFeeAllowance && (
                                      <button
                                        type="button"
                                        onClick={() => handleRevertItem(milestone.id, item)}
                                        aria-label={`Revert ${item.materialName}`}
                                        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-accent)]"
                                      >
                                        <ArrowCounterClockwise size={14} />
                                      </button>
                                    )}
                                    {!isFeeAllowance && <button
                                      type="button"
                                      onClick={() => removeMilestoneItem(milestone.id, item.id)}
                                      aria-label={`Delete ${item.materialName}`}
                                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border-light)] text-[var(--color-error)]"
                                    >
                                      <Trash size={14} />
                                    </button>}
                                  </div>
                                </div>
                                {whyOpenId === item.id && <LineWhyPanel item={item} stage={milestone.id} />}
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {/* Milestone Footer Actions (Add Item & Contingency) */}
                    <div className="border-t border-[var(--color-border-light)] bg-[var(--color-background)] p-3.5 sm:px-6">
                      {addingToMilestone === milestone.id ? (
                        <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-2xs">
                          <p className="text-xs font-bold text-[var(--color-text)]">{isContingency ? 'Contingency allowance · 1 lot' : 'Add Custom Line Item'} · {MILESTONE_LABELS[milestone.id] || milestone.id}</p>
                          {!isContingency && <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                            <input
                              type="text"
                              placeholder="Material name..."
                              value={newItemName}
                              onChange={(e) => setNewItemName(e.target.value)}
                              aria-label="Custom item material name"
                              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] min-h-11 min-w-0 p-2 text-base text-[var(--color-text)] sm:col-span-2"
                            />
                            <input
                              type="number"
                              placeholder="Qty"
                              value={newItemQty}
                              onChange={(e) => setNewItemQty(e.target.value)}
                              aria-label="Custom item quantity"
                              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] min-h-11 min-w-0 p-2 text-base text-[var(--color-text)]"
                            />
                            <input
                              type="text"
                              placeholder="Unit (e.g. m³, bags)"
                              value={newItemUnit}
                              onChange={(e) => setNewItemUnit(e.target.value)}
                              aria-label="Custom item unit"
                              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] min-h-11 min-w-0 p-2 text-base text-[var(--color-text)]"
                            />
                          </div>}
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <div className="flex items-center gap-1 text-xs">
                              <span className="text-[var(--color-text-muted)] font-medium">{isContingency ? 'Quote (USD)' : 'Unit price (USD)'}</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                autoFocus={isContingency}
                                value={newItemPrice}
                                onChange={(e) => setNewItemPrice(e.target.value)}
                                aria-label={isContingency ? 'Contingency quote in USD' : 'Custom item unit price USD'}
                                className="min-h-11 w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-1.5 text-base tabular-nums text-[var(--color-text)] font-bold"
                              />
                            </div>
                            {newItemPrice === '' && <p className="text-xs text-[var(--color-text-muted)]">{QUOTE_PENDING}. Leave blank to price later.</p>}
                            {Number(newItemPrice) < 0 && <p role="alert" className="text-xs text-[var(--color-error)]">Enter zero or more.</p>}
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setAddingToMilestone(null)}
                                className="rounded-lg border border-[var(--color-border)] min-h-11 px-3 py-1.5 text-xs font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-background)]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAddCustomSubmit(milestone.id)}
                                className="min-h-11 rounded-lg bg-[var(--color-estimate-action)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                              >
                                Add Line Item
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => startLine(milestone.id, false)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] min-h-11 px-3 py-1.5 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-background)] transition-none shadow-2xs"
                            >
                              <Plus size={14} className="text-[var(--color-accent)]" /> Add Item
                            </button>
                            {milestone.id !== 'project_fees' && <button
                              type="button"
                              onClick={() => startLine(milestone.id, true)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-estimate-action)]/30 bg-[var(--color-accent-bg)] min-h-11 px-3 py-1.5 text-xs font-semibold text-[var(--pw-ink-1d4ed8)] hover:opacity-90 transition-none shadow-2xs"
                            >
                              <Plus size={14} /> Add contingency
                            </button>}
                          </div>
                          <span className="text-xs text-[var(--color-text-muted)] font-semibold">
                            Subtotal: {formatUSD(subtotal)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </AnimatePresence>
            </section>
          );
        })}
      </div>

      {/* ── Footer Grand Total Banner ───────────────────────────────────────── */}
      <section className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-primary)] p-5 text-[var(--color-surface)] shadow-md">
        <div>
          <p className="text-xs uppercase tracking-wider text-[var(--color-text-muted)] font-semibold">Finalized BOQ Total</p>
          <p className="text-2xl sm:text-3xl font-black text-[var(--color-surface)]">{formatUSD(grandTotal)}</p>
          <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
            {laborType === 'materials_labor'
              ? 'Includes priced materials, labour and professional fees for the active scope.'
              : 'Includes priced materials and professional fees for the active scope. Labour is not included.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleExpandAll}
            className="min-h-11 rounded-xl border border-[var(--color-primary-light)] bg-[var(--color-primary-dark)] px-4 py-2.5 text-xs font-bold text-[var(--color-surface)] hover:bg-[var(--color-primary-light)] transition-none"
          >
            {allExpanded ? 'Collapse All' : 'Expand All'}
          </button>
        </div>
      </section>
    </div>
  );
}
