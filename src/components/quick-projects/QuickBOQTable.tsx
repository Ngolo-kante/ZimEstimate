'use client';

import { formatUsd } from '@/lib/format';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Download,
  FloppyDisk,
  Lock,
  Plus,
  ToggleLeft,
  ToggleRight,
  Warning,
} from '@phosphor-icons/react';
import { groupByCategory, priceQuickEstimate } from '@/lib/quick-projects/engine/boqEngine';
import type { BOQItem, LaborConfig, ProjectType } from '@/lib/quick-projects/engine/types';
import LaborSection from './LaborSection';
import CostDonut from '@/components/ui/CostDonut';
import { quickCostSlices } from '@/lib/quick-projects/costSplit';
import ContractorMarkup from './ContractorMarkup';
import { useAuth } from '@/components/providers/AuthProvider';
import { persistQuickBOQSession, PENDING_QUICK_SAVE_KEY } from '@/lib/services/quickBoq';
import Button from '@/components/ui/Button';
import FindContractorCTA from '@/components/contractors/FindContractorCTA';
import ContactSupportLink from '@/components/support/ContactSupportLink';

// ─── Props ────────────────────────────────────────────────────────────────────

interface QuickBOQTableProps {
  projectType: ProjectType;
  initialItems: BOQItem[];
  labor: LaborConfig;
  onLaborChange: (l: LaborConfig) => void;
  isContractor?: boolean;
  initialMarkupPct?: number;
  onSave?: (items: BOQItem[], markupPct: number) => void;
  /**
   * The answers this BOQ was calculated from. Carried through the sign-in
   * bounce so the estimate can be recalculated or edited afterwards — without
   * them a restored session had a BOQ it could no longer explain.
   */
  answers?: Record<string, unknown>;
  /** Where to return after signing in. Defaults to this project's wizard. */
  returnTo?: string;
}

// ─── Currency formatter ───────────────────────────────────────────────────────

function fmt(amount: number, currency: 'USD' | 'ZWG', zwgRate: number): string {
  const val = currency === 'ZWG' ? amount * zwgRate : amount;
  const sym = currency === 'ZWG' ? 'ZiG' : '$';
  return currency === 'USD' ? formatUsd(val) : `${sym} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function QuickBOQTable({
  projectType,
  initialItems,
  labor,
  onLaborChange,
  isContractor = false,
  initialMarkupPct = 0,
  onSave,
  answers = {},
  returnTo,
}: QuickBOQTableProps) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const [items, setItems] = useState<BOQItem[]>(initialItems);
  const [markupPct, setMarkupPct] = useState(initialMarkupPct);
  const [currency] = useState<'USD' | 'ZWG'>('USD');
  const [clientView, setClientView] = useState(false);
  const [expandedDescriptions, setExpandedDescriptions] = useState<Set<string>>(new Set());
  const toggleDescription = (id: string) => setExpandedDescriptions((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const zwgRate = 27;
  const hasPrice = (item: BOQItem) =>
    item.unitCostUsd > 0 || (item.id === 'sol_install' && answers.install_quote_usd === 0);

  // ── Mutations ────────────────────────────────────────────────────────────
  const toggleItem = useCallback((id: string) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, included: !i.included } : i)));
  }, []);

  const updateQty = useCallback((id: string, qty: number) => {
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, quantity: qty, totalCostUsd: qty * i.unitCostUsd } : i)),
    );
  }, []);

  const updatePrice = useCallback(
    (id: string, priceDisplay: number) => {
      const priceUsd = currency === 'ZWG' ? priceDisplay / zwgRate : priceDisplay;
      setItems((prev) =>
        prev.map((i) => (i.id === id ? { ...i, unitCostUsd: priceUsd, totalCostUsd: i.quantity * priceUsd } : i)),
      );
    },
    [currency, zwgRate],
  );

  const addCustomItem = useCallback((category: string) => {
    const id = `custom-${category}-${Date.now()}`;
    setItems((prev) => [
      ...prev,
      {
        id,
        category,
        description: 'Custom item',
        quantity: 1,
        unit: 'each',
        unitCostUsd: 0,
        totalCostUsd: 0,
        included: true,
        owned: false,
        optional: true,
      },
    ]);
  }, []);

  const { materialsTotal, materialsSubtotal, allItems, totals } = useMemo(
    () => priceQuickEstimate(items, labor, markupPct, currency, zwgRate),
    [items, labor, markupPct, currency, zwgRate],
  );
  const grouped = useMemo(() => groupByCategory(allItems), [allItems]);
  const costSlices = useMemo(() => quickCostSlices(allItems), [allItems]);

  // ── Auth gate ──────────────────────────────────────────────────────────
  function handleAuthGatedAction(action: 'save' | 'pdf') {
    if (!isAuthenticated) {
      persistQuickBOQSession({
        projectType,
        answers,
        boqItems: items,
        labor,
        markupPct,
        currency,
      });
      const destination = returnTo ?? `/quick-projects/${projectType}`;
      // Resume the save automatically on the way back. Without this the user
      // signed in, landed on their restored BOQ, and had to find and press Save
      // a second time — having already pressed it once.
      if (action === 'save') sessionStorage.setItem(PENDING_QUICK_SAVE_KEY, projectType);
      router.push(`/auth/login?redirect=${encodeURIComponent(destination)}`);
      return;
    }
    if (action === 'save' && onSave) onSave(items, markupPct);
    if (action === 'pdf') window.print();
  }

  // ── Resume a save that bounced through sign-in ─────────────────────────
  // Guarded by a ref because onSave is a fresh closure on most renders, and
  // depending on it would fire the save repeatedly.
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current || !isAuthenticated || !onSave) return;
    if (sessionStorage.getItem(PENDING_QUICK_SAVE_KEY) !== projectType) return;
    resumedRef.current = true;
    sessionStorage.removeItem(PENDING_QUICK_SAVE_KEY);
    onSave(items, markupPct);
  }, [isAuthenticated, onSave, projectType, items, markupPct]);

  // ── Client view (contractor feature) ───────────────────────────────────
  if (isContractor && clientView) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-[var(--color-worksheet-title)]">Project Cost Summary</h2>
          <button
            onClick={() => setClientView(false)}
            className="text-sm font-medium text-[var(--color-navbar-link)] hover:text-[var(--color-navbar-link-hover)] transition-none"
          >
            Back to full BOQ
          </button>
        </div>
        <div className="rounded-xl border border-[var(--color-worksheet-track)] bg-[var(--color-surface-raised)] overflow-hidden">
          <table className="min-w-full text-sm">
            <tbody>
              {Object.entries(grouped).map(([cat, catItems]) => {
                const catTotal = catItems
                  .filter((i) => i.included && !i.owned)
                  .reduce((s, i) => s + i.totalCostUsd, 0);
                if (!catTotal) return null;
                return (
                  <tr key={cat} className="border-t border-[var(--color-worksheet-rule-soft)] first:border-t-0">
                    <td className="px-4 py-3 font-medium text-[var(--color-worksheet-label)]">{cat === 'Labor' ? 'Labour' : cat}</td>
                    <td className="whitespace-nowrap font-mono tabular-nums px-4 py-3 text-right font-medium text-[var(--color-worksheet-title)]">
                      {fmt(catTotal, currency, zwgRate)}
                    </td>
                  </tr>
                );
              })}
              {markupPct > 0 && (
                <tr className="border-t border-[var(--color-worksheet-track)] bg-[var(--color-worksheet-row)]">
                  <td className="px-4 py-3 text-[var(--color-worksheet-detail)]">Contractor markup ({markupPct}%)</td>
                  <td className="whitespace-nowrap font-mono tabular-nums px-4 py-3 text-right font-medium text-[var(--color-worksheet-title)]">
                    {fmt(totals.markupUsd, currency, zwgRate)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="rounded-xl border border-[var(--color-worksheet-track)] bg-[var(--studio-steel)] px-5 py-4 text-[var(--color-on-navy)]">
          <p className="text-xs uppercase tracking-wider text-[var(--color-worksheet-faint)]">Grand Total</p>
          <p className="whitespace-nowrap font-mono tabular-nums text-2xl font-bold">
            {fmt(totals.grandTotalUsd, currency, zwgRate)}
          </p>
        </div>
      </div>
    );
  }

  // ── Full BOQ view ──────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h2 className="text-xl font-bold text-[var(--color-worksheet-title)]">Bill of Quantities</h2>
        <div className="flex items-center gap-2">

          {isContractor && (
            <button
              onClick={() => setClientView(true)}
              className="min-h-11 rounded-lg border border-[var(--color-worksheet-field-border)] bg-[var(--color-surface-raised)] px-3 py-1.5 text-xs font-medium text-[var(--color-worksheet-detail)] hover:bg-[var(--color-worksheet-row)] transition-none"
            >
              Client view
            </button>
          )}

          <button
            onClick={() => handleAuthGatedAction('pdf')}
            className="min-h-11 inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-worksheet-field-border)] bg-[var(--color-surface-raised)] px-3 py-1.5 text-xs font-medium text-[var(--color-worksheet-detail)] hover:bg-[var(--color-worksheet-row)] transition-none"
          >
            {!isAuthenticated && <Lock size={12} />}
            <Download size={14} />
            PDF
          </button>

          <Button size="sm" onClick={() => handleAuthGatedAction('save')} className="min-h-11">
            {!isAuthenticated && <Lock size={12} />}<FloppyDisk size={14} /> Save BOQ
          </Button>
        </div>
      </div>

      {/* ── Owned items notice ──────────────────────────────────────────── */}
      {items.some((i) => i.owned) && (
        <div className="flex items-center gap-2 rounded-lg border border-[var(--color-allowance-border)] bg-[var(--color-allowance-bg)] px-4 py-2.5 text-sm text-[var(--color-allowance-detail)]">
          <Warning size={16} className="flex-shrink-0" />
          Items you already own are shown but excluded from the total cost.
        </div>
      )}

      {/* ── Where the money goes ─────────────────────────────────────── */}
      {costSlices.some((slice) => slice.value > 0) && (
        <section aria-labelledby="quick-cost-split" className="rounded-xl border border-[var(--color-worksheet-track)] bg-[var(--color-surface-raised)] p-4 sm:p-5">
          <h3 id="quick-cost-split" className="mb-4 text-base font-bold text-[var(--color-worksheet-title)]">Where the money goes</h3>
          <CostDonut
            size="sm"
            slices={costSlices}
            hideEmpty
            centerLabel={totals.markupUsd > 0 ? 'Before markup' : 'Total'}
            format={(usd) => fmt(usd, currency, zwgRate)}
          />
        </section>
      )}

      {/* ── Flat item list ──────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-xl border border-[var(--color-worksheet-track)] bg-[var(--color-surface-raised)]">
        {/* Phones: one compact card per item — the six-column table was about
            570px wide in a 293px column and needed sideways scrolling. */}
        <ul className="divide-y divide-[var(--color-worksheet-rule-soft)] sm:hidden">
          {allItems.map((item) => {
            const dimmed = item.owned || !item.included;
            const displayUnit = currency === 'ZWG' ? item.unitCostUsd * zwgRate : item.unitCostUsd;
            return (
              <li key={item.id} className={`px-3 py-3 ${dimmed ? 'bg-[var(--color-worksheet-row)]' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      aria-expanded={expandedDescriptions.has(item.id)}
                      onClick={() => toggleDescription(item.id)}
                      className="min-h-11 min-w-0 w-full text-left text-sm font-medium text-[var(--color-worksheet-strong)] focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <span className={`[overflow-wrap:anywhere] ${expandedDescriptions.has(item.id) ? '' : 'line-clamp-2'}`}>{item.description}</span>
                    </button>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {item.brand && <span className="rounded bg-[var(--color-choice-wash)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-navbar-link-hover)]">{item.brand}</span>}
                      {item.owned && <span className="rounded bg-[var(--color-worksheet-inset)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-worksheet-detail)]">Owned</span>}
                      {item.optional && <span className="rounded bg-[var(--color-allowance-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-allowance-label)]">Optional</span>}
                    </div>
                  </div>
                  {!item.owned && (
                    <button
                      type="button"
                      aria-label={`${item.included ? 'Remove' : 'Add'} ${item.description} ${item.included ? 'from' : 'to'} the BOQ`}
                      aria-pressed={item.included}
                      onClick={() => toggleItem(item.id)}
                      className="min-h-11 min-w-11 -m-1 p-2 rounded hover:bg-[var(--color-worksheet-inset)]"
                    >
                      {item.included ? <ToggleRight size={24} weight="fill" className="text-[var(--color-included-toggle)]" /> : <ToggleLeft size={24} className="text-[var(--color-worksheet-caption)]" />}
                    </button>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-[1fr_auto_1fr_auto] items-center gap-1.5 text-xs text-[var(--color-worksheet-detail)]">
                  <label className="grid gap-0.5">
                    <span>Qty ({item.unit})</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={Math.round(item.quantity * 100) / 100}
                      min={0}
                      step={0.01}
                      disabled={dimmed}
                      onChange={(e) => updateQty(item.id, parseFloat(e.target.value) || 0)}
                      className="min-h-11 w-full rounded border border-[var(--color-worksheet-field-border)] px-2 py-1.5 text-base text-[var(--color-worksheet-strong)] disabled:opacity-50"
                    />
                  </label>
                  <span className="pt-4">×</span>
                  <label className="grid gap-0.5">
                    <span>Unit price</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={parseFloat(displayUnit.toFixed(2))}
                      min={0}
                      step={0.01}
                      disabled={dimmed}
                      onChange={(e) => updatePrice(item.id, parseFloat(e.target.value) || 0)}
                      className="min-h-11 w-full rounded border border-[var(--color-worksheet-field-border)] px-2 py-1.5 text-base text-[var(--color-worksheet-strong)] disabled:opacity-50"
                    />
                  </label>
                  <span className="pt-4 pl-1 text-right text-sm font-semibold text-[var(--color-worksheet-strong)] whitespace-nowrap">
                    {dimmed ? '\u2014' : hasPrice(item) ? fmt(item.totalCostUsd, currency, zwgRate) : <span className="text-[var(--color-worksheet-faint)]">No price yet</span>}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="hidden overflow-x-auto sm:block">
          <table className="min-w-full text-sm">
            <thead className="bg-[var(--color-worksheet-row)] text-xs uppercase tracking-wide text-[var(--color-worksheet-caption)]">
              <tr>
                <th className="px-4 py-2.5 text-left">Description</th>
                <th className="px-4 py-2.5 text-left w-24">Qty</th>
                <th className="px-4 py-2.5 text-left">Unit</th>
                <th className="px-4 py-2.5 text-left w-28">Unit Price</th>
                <th className="px-4 py-2.5 text-left">Line Total</th>
                <th className="px-4 py-2.5 text-center w-12" />
              </tr>
            </thead>
            <tbody>
              {allItems.map((item) => {
                const dimmed = item.owned || !item.included;
                const displayUnit =
                  currency === 'ZWG' ? item.unitCostUsd * zwgRate : item.unitCostUsd;
                const lineTotal = item.totalCostUsd;

                return (
                  <tr
                    key={item.id}
                    className={`border-t border-[var(--color-worksheet-rule-soft)] ${dimmed ? 'bg-[var(--color-worksheet-row)]' : ''}`}
                  >
                    {/* Description */}
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                      type="button"
                      aria-expanded={expandedDescriptions.has(item.id)}
                      onClick={() => toggleDescription(item.id)}
                      className="min-h-11 min-w-0 w-full text-left text-sm font-medium text-[var(--color-worksheet-strong)] focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <span className={`[overflow-wrap:anywhere] ${expandedDescriptions.has(item.id) ? '' : 'line-clamp-2'}`}>{item.description}</span>
                    </button>
                        {item.brand && (
                          <span className="inline-block rounded bg-[var(--color-choice-wash)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-navbar-link-hover)]">
                            {item.brand}
                          </span>
                        )}
                        {item.owned && (
                          <span className="inline-block rounded bg-[var(--color-worksheet-inset)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-worksheet-caption)]">
                            Owned
                          </span>
                        )}
                        {item.optional && (
                          <span className="inline-block rounded bg-[var(--color-allowance-bg)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-allowance-label)]">
                            Optional
                          </span>
                        )}
                      </div>
                      {item.notes && (
                        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{item.notes}</p>
                      )}
                    </td>

                    {/* Qty */}
                    <td className="px-4 py-2.5">
                      <input
                        type="number"
                        value={Math.round(item.quantity * 100) / 100}
                        min={0}
                        step={0.01}
                        disabled={dimmed}
                        onChange={(e) =>
                          updateQty(item.id, parseFloat(e.target.value) || 0)
                        }
                        className="w-20 rounded border border-[var(--color-worksheet-field-border)] px-2 py-1 text-sm disabled:opacity-50"
                      />
                    </td>

                    {/* Unit */}
                    <td className="px-4 py-2.5 text-[var(--color-worksheet-detail)]">{item.unit}</td>

                    {/* Unit price */}
                    <td className="px-4 py-2.5">
                      <input
                        type="number"
                        value={parseFloat(displayUnit.toFixed(2))}
                        min={0}
                        step={0.01}
                        disabled={dimmed}
                        onChange={(e) =>
                          updatePrice(item.id, parseFloat(e.target.value) || 0)
                        }
                        className="w-24 rounded border border-[var(--color-worksheet-field-border)] px-2 py-1 text-sm disabled:opacity-50"
                      />
                    </td>

                    {/* Line total */}
                    <td className="whitespace-nowrap font-mono tabular-nums px-4 py-2.5 font-medium text-[var(--color-worksheet-strong)]">
                      {dimmed ? '\u2014' : hasPrice(item) ? fmt(lineTotal, currency, zwgRate) : <span className="text-[var(--color-worksheet-faint)]">No price yet</span>}
                    </td>

                    {/* Toggle */}
                    <td className="px-4 py-2.5 text-center">
                      {!item.owned && (
                        <button
                          type="button"
                          title={item.included ? 'Remove from BOQ' : 'Add to BOQ'}
                          aria-label={`${item.included ? 'Remove' : 'Add'} ${item.description} ${item.included ? 'from' : 'to'} the BOQ`}
                          aria-pressed={item.included}
                          onClick={() => toggleItem(item.id)}
                          className="p-1 rounded hover:bg-[var(--color-worksheet-inset)] transition-none"
                        >
                          {item.included ? (
                            <ToggleRight
                              size={22}
                              weight="fill"
                              className="text-[var(--color-included-indicator)]"
                            />
                          ) : (
                            <ToggleLeft size={22} className="text-[var(--color-worksheet-faint)]" />
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Add custom item — on phones too. */}
        <div className="flex flex-wrap gap-2 border-t border-[var(--color-worksheet-rule-soft)] p-3">
          <button
            type="button"
            onClick={() => addCustomItem('Custom')}
            className="min-h-11 inline-flex items-center gap-1 rounded-lg border border-[var(--color-worksheet-field-border)] px-3 py-2 text-xs font-medium text-[var(--color-worksheet-label)] hover:bg-[var(--color-worksheet-row)] transition-none"
          >
            <Plus size={12} /> Add Item
          </button>
        </div>
      </div>

      {/* ── Labor section ──────────────────────────────────────────────── */}
      <LaborSection
        labor={labor}
        materialsTotal={materialsTotal}
        materialsSubtotal={materialsSubtotal}
        onChange={onLaborChange}
        currency={currency}
        zwgRate={zwgRate}
      />

      {/* ── Contractor markup ──────────────────────────────────────────── */}
      {isContractor && (
        <ContractorMarkup
          markupPct={markupPct}
          subtotalUsd={totals.subtotalUsd}
          currency={currency}
          zwgRate={zwgRate}
          onChange={setMarkupPct}
        />
      )}

      {/* ── Grand Total (dark box — matching manual builder) ──────────── */}
      <div className="rounded-xl border border-[var(--color-worksheet-track)] bg-[var(--studio-steel)] px-5 py-4 text-[var(--color-on-navy)]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider text-[var(--color-worksheet-faint)]">Grand Total</p>
            <p className="whitespace-nowrap font-mono tabular-nums text-2xl font-bold mt-0.5">
              {fmt(totals.grandTotalUsd, currency, zwgRate)}
            </p>
          </div>
          {markupPct > 0 && (
            <div className="text-right text-sm">
              <p className="text-[var(--color-worksheet-faint)]">
                Subtotal: {fmt(totals.subtotalUsd, currency, zwgRate)}
              </p>
              <p className="text-[var(--color-worksheet-faint)]">
                Markup ({markupPct}%): {fmt(totals.markupUsd, currency, zwgRate)}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── Next step ──────────────────────────────────────────────────── */}
      <FindContractorCTA projectType={projectType} />

      {/* ── Disclaimer ─────────────────────────────────────────────────── */}
      <div className="rounded-lg border border-[var(--color-worksheet-track)] bg-[var(--color-worksheet-row)] px-4 py-3 text-xs text-[var(--color-worksheet-caption)] leading-relaxed">
        <p className="font-medium text-[var(--color-worksheet-detail)] mb-1">Disclaimer</p>
        <p>
          This estimate is based on typical Zimbabwe market rates and may vary based on
          site-specific conditions, ground composition, and material availability. Final
          costs are subject to a professional site assessment and hydrogeologist&apos;s
          report. {projectType === 'borehole'
            ? 'Drilling and solar pump prices follow drillers’ and installers’ published packages, October 2026. Outside Harare, drilling usually costs $100–200 more, mostly for transport. Change any quantity or price to match the quotes you get.'
            : 'Prices are indicative as of Q1 2026 and subject to change.'}
        </p>
        {/* Users spot bad prices before we do — a face brick was priced per
            thousand against a per-brick count for a long time before anyone
            noticed. This makes reporting one a single click. */}
        <p className="mt-2">
          Spotted a price that looks wrong?{' '}
          <ContactSupportLink className="inline-flex min-h-11 items-center" category="bug" subject="Price looks wrong" showIcon={false}>
            Tell us
          </ContactSupportLink>
        </p>
      </div>
    </div>
  );
}
