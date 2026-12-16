'use client';

import Switch from '@/components/ui/Switch';

import { parseBudgetInput } from '@/lib/estimators/budgetInput';
import { formatUsd, formatQuantity } from '@/lib/format';

import '@/styles/budget-explorer.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence } from 'framer-motion';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import CostDonut, { SERIES_COLORS } from '@/components/ui/CostDonut';
import {
  Drop,
  Lightning,
  ShieldCheck,
  Truck,
  CaretDown,
  CaretUp,
  CheckCircle,
  Warning,
  Info,
  FloppyDisk,
  ShareNetwork,
  FileText,
  CaretLeft,
  Funnel,
  Gauge,
} from '@phosphor-icons/react';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/components/providers/AuthProvider';
import { gateSaveBehindSignIn } from '@/lib/services/quickBoq';
import { BOREHOLE_PRICES as P, LOCATION_DEFAULTS, boreholeAreaType, inHarareArea } from '@/lib/quick-projects/borehole/catalog';
import { calculateBoreholeBOQ } from '@/lib/quick-projects/borehole/calculations';
// Shared with calculations.ts. These used to be defined here as well, and the
// two copies drifted — the explorer showed one casing grade and the BOQ quoted
// another.
import {
  fitBoreholeToBudget,
  getCasingExtras,
  getCasingLabel,
  getDrillingCost,
  getExtraDrillingMetres,
  getPumpPrice,
  getPumpSetCost,
  getSurveyCost,
  getTankCost,
  getTransportCost,
  TRANSPORT_NOTE,
  type CasingGrade,
  type PumpType,
  type TankSize,
} from '@/lib/quick-projects/borehole/pricing';
import type { BOQItem, LaborConfig, Answers } from '@/lib/quick-projects/engine/types';
import {
  BOREHOLE_CARD_IDS,
  decodeBoreholeExplorerState,
  encodeBoreholeExplorerState,
} from '@/lib/quick-projects/borehole/explorerUrl';
import QuickBOQTable from './QuickBOQTable';
import { captureProductEvent, getBudgetBand } from '@/lib/productAnalytics';

const estimateSeriesColors = ['var(--color-settings-heading)', ...SERIES_COLORS.slice(1)];

// ─── Types ─────────────────────────────────────────────────────────────────────

interface ComponentCard {
  id: string;
  label: string;
  icon: React.ReactNode;
  enabled: boolean;
  cost: number;
  description: string;
}

// ─── Props ─────────────────────────────────────────────────────────────────────

interface BoreholeBudgetExplorerProps {
  /** Omitted where the page already shows how to get elsewhere (the budget page's tabs). */
  onBack?: () => void;
  /** Names the destination; the default matches the wizard these came from. */
  backLabel?: string;
  isContractor?: boolean;
  onSave?: (items: BOQItem[], answers: Answers, labor: LaborConfig, markupPct: number) => void | Promise<void>;
}

// ─── Component ─────────────────────────────────────────────────────────────────

export default function BoreholeBudgetExplorer({ onBack, backLabel = 'Back to Borehole Setup', isContractor = false, onSave }: BoreholeBudgetExplorerProps) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  // Budget
  // The field holds raw text and the number is derived from it. Clamping with
  // Math.max(1000, ...) inside onChange meant every keystroke snapped back to
  // 1000, so the field could not be cleared and a value could not be typed
  // downward — pressing backspace on "5000" jumped straight to 1000 again.
  const [budgetInput, setBudgetInput] = useState<string>('5000');
  const { amount: budget, error: budgetError } = parseBudgetInput(budgetInput, 'whole');
  const setBudget = (amount: number) => setBudgetInput(String(amount));

  const budgetNotice = (() => {
    if (budgetError) return { tone: 'error', text: budgetError };
    if (budget === null) {
      return { tone: 'hint' as const, text: 'Enter what you have available and we will show what it covers.' };
    }
    if (budget < 2000) {
      return {
        tone: 'warn' as const,
        text: 'Most boreholes in Zimbabwe start near $2,500 once drilling, casing and a pump are counted. This will show you how far short you are.',
      };
    }
    if (budget > 100000) {
      return {
        tone: 'warn' as const,
        text: 'That is far above a typical residential borehole — worth checking the figure before you plan around it.',
      };
    }
    return null;
  })();

  // Depth slider
  const [depth, setDepth] = useState<number>(40);

  // Purpose
  const [purpose, setPurpose] = useState<'domestic' | 'commercial'>('domestic');

  // Location
  const [location, setLocation] = useState<string>('other');

  // Enabled cards
  const [enabledCards, setEnabledCards] = useState<Record<string, boolean>>({
    drilling: true,
    casing: true,
    pump: true,
    tank: true,
    services: true,
    permits: true,
    transport: true,
  });

  // Options
  const [pumpType, setPumpType] = useState<PumpType>('solar');
  const [casingGrade, setCasingGrade] = useState<CasingGrade>('class_6');
  const [tankSize, setTankSize] = useState<TankSize>('5000');
  const [useCombo, setUseCombo] = useState(true);

  // Expanded card
  const [expandedCard, setExpandedCard] = useState<string | null>(null);

  // Set once the user picks a component themselves, after which the budget
  // stops re-choosing for them. Without this, changing the budget would
  // silently overwrite a pump they had deliberately selected — the explorer
  // would be arguing with them.
  const [userPickedComponents, setUserPickedComponents] = useState(false);

  // BOQ view
  const [boqItems, setBoqItems] = useState<BOQItem[] | null>(null);
  const [labor, setLabor] = useState<LaborConfig>({ enabled: false, method: 'percentage', percentage: 25 });

  const [isSaving, setIsSaving] = useState(false);


  const { success: showSuccess, error: showError } = useToast();

  const locMeta = LOCATION_DEFAULTS[location] || LOCATION_DEFAULTS.other;
  const areaType = boreholeAreaType(location);

  // ── Fit the configuration to the budget ──────────────────────────────────
  // The heading asks "what can your budget buy?" and this is what makes that
  // true. Before it, the explorer held fixed defaults and reported $5,495
  // allocated whether the budget was $15,000 or $2,000 — a maxed-out bar and
  // "$3,495 over" that no amount of typing would change.
  const fit = useMemo(
    () => budget === null ? null : fitBoreholeToBudget({ budget, depth, purpose, areaType, councilFee: locMeta.councilFee, location }),
    [budget, depth, purpose, areaType, locMeta.councilFee, location],
  );

  useEffect(() => {
    // Once someone has chosen a pump or a casing grade themselves, that choice
    // is theirs to keep. Re-fitting from here would overwrite it every time
    // they nudged the budget.
    if (userPickedComponents || !fit) return;
    setPumpType(fit.pumpType);
    setCasingGrade(fit.casingGrade);
    setTankSize(fit.tankSize);
    setUseCombo(fit.useCombo);
  }, [fit, userPickedComponents]);
  /* Open on the borehole a shared link describes. Read after mount, from
     window.location, like the page around it: this component is also
     server-rendered, where there is no URL, and reading it into the initial
     state would make the two renders disagree.

     It must come after the budget re-fit effect above. Effects run in order,
     and on mount the re-fit still sees userPickedComponents as false — so if
     it ran second it overwrote the shared pump, casing and tank with the
     budget's own picks. */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shared = decodeBoreholeExplorerState(params);
    // The link decoder rounds budgets. Validate the original text like a paste.
    const rawBudget = params.get('budget');
    if (rawBudget !== null) setBudgetInput(rawBudget);
    if (shared.depth !== undefined) setDepth(shared.depth);
    if (shared.purpose) setPurpose(shared.purpose);
    if (shared.location) setLocation(shared.location);
    if (shared.enabledCards) setEnabledCards(shared.enabledCards);
    if (shared.userPickedComponents) {
      // Set before the components, so the budget re-fit never overwrites them.
      setUserPickedComponents(true);
      if (shared.pumpType) setPumpType(shared.pumpType);
      if (shared.casingGrade) setCasingGrade(shared.casingGrade);
      if (shared.tankSize) setTankSize(shared.tankSize);
      if (shared.useCombo !== undefined) setUseCombo(shared.useCombo);
    }
  }, []);
  const diameter = purpose === 'domestic' ? '140mm' as const : '180mm' as const;

  // ── Costs ─────────────────────────────────────────────────────────────────
  const costs = useMemo(() => {
    // The 40 m package carries 20 m of Class 6 casing, the gravel and seal;
    // the casing card is only what a better grade adds.
    const drillingCost = enabledCards.drilling ? getDrillingCost(depth) : 0;
    const casingCost = enabledCards.casing ? getCasingExtras(casingGrade, diameter).total : 0;

    const pump = getPumpPrice(pumpType, depth);
    const pumpCost = enabledCards.pump ? getPumpSetCost(pumpType, depth, purpose) : 0;

    const tank = getTankCost(tankSize, useCombo);
    const tankCost = enabledCards.tank ? tank.cost : 0;

    const surveyCost = getSurveyCost(areaType);
    const servicesCost = enabledCards.services
      ? surveyCost + P.borehole_flushing + P.yield_test + P.water_test_bacteriological
      : 0;

    const permitsCost = enabledCards.permits ? P.zinwa_permit_gw1 + locMeta.councilFee : 0;

    const transportCost = enabledCards.transport ? getTransportCost(location) : 0;

    return {
      drilling: drillingCost,
      casing: casingCost,
      pump: pumpCost,
      tank: tankCost,
      services: servicesCost,
      permits: permitsCost,
      transport: transportCost,
      pumpDesc: pump.desc,
      tankDesc: tank.desc,
      casingLabel: getCasingLabel(casingGrade),
    };
  }, [enabledCards, depth, pumpType, casingGrade, tankSize, useCombo, purpose, diameter, areaType, locMeta, location]);

  const totalAllocated = Object.entries(costs)
    .filter(([k]) => !['pumpDesc', 'tankDesc', 'casingLabel'].includes(k))
    .reduce((s, [, v]) => s + (typeof v === 'number' ? v : 0), 0);
  const remaining = budget === null ? 0 : budget - totalAllocated;

  const setCardEnabled = useCallback((id: string, checked: boolean) => {
    setEnabledCards((prev) => ({ ...prev, [id]: checked }));
  }, []);

  const toggleExpand = useCallback((id: string) => {
    setExpandedCard((prev) => (prev === id ? null : id));
  }, []);

  if (!fit || budget === null) return renderExplorer(null);

  const budgetPct = Math.min(100, Math.round((totalAllocated / budget) * 100));

  // Everything the user chose. Previously only the first six went across, so
  // the BOQ re-picked the pump, the casing grade and the tank for itself and
  // ignored every component switched off here.
  const buildAnswers = (): Answers => ({
    estimate_mode: 'budget',
    configured: true,
    budget_amount: String(budget),
    budget_depth: String(depth),
    borehole_purpose: purpose,
    project_location: location,
    area_type: areaType,
    pump_power_source: pumpType,
    casing_class: casingGrade,
    tank_capacity: tankSize,
    use_combo: useCombo,
    include_drilling: enabledCards.drilling,
    include_casing: enabledCards.casing,
    include_pump: enabledCards.pump,
    include_tank: enabledCards.tank,
    include_services: enabledCards.services,
    include_permits: enabledCards.permits,
    include_transport: enabledCards.transport,
  });

  // Generate BOQ using existing budget calculator
  const generateBOQ = () => {
    setBoqItems(calculateBoreholeBOQ(buildAnswers()));
  };

  // Saves from the action row rather than from inside the BOQ table, so the
  // three budget tabs offer the same actions in the same place. The dialog that
  // used to sit here asked for a project name and then discarded it — it only
  // ever called generateBOQ, so nothing was saved.
  const handleSaveProject = async () => {
    if (!onSave) return;
    const answers = buildAnswers();
    const items = calculateBoreholeBOQ(answers);

    // Signed out, this used to call onSave anyway; createQuickBOQ returned
    // "Not authenticated" and nothing was shown. Pressing Save and getting
    // silence reads as a broken button, not as "you need an account".
    const signInUrl = gateSaveBehindSignIn({
      isAuthenticated,
      projectType: 'borehole',
      answers: answers as unknown as Record<string, unknown>,
      boqItems: items,
      labor,
    });
    if (signInUrl) {
      router.push(signInUrl);
      return;
    }

    setIsSaving(true);
    try {
      await onSave(items, answers, labor, 0);
    } finally {
      setIsSaving(false);
    }
  };

  const handleShare = async () => {
    const shareText = [
      'ZimEstimate Borehole Budget',
      `Budget: ${formatUsd(budget)}`,
      `Depth: ${depth}m`,
      `Pump: ${pumpType}`,
      `Allocated: ${formatUsd(totalAllocated, { wholeDollars: true })} (${budgetPct}% of budget)`,
    ].join('\n');

    /* A link that rebuilds this borehole, rather than the page's bare address,
       which opened an empty explorer for whoever received it. */
    const link = `${window.location.origin}/quick-budget?${encodeBoreholeExplorerState({
      budget,
      depth,
      purpose,
      location,
      enabledCards: Object.fromEntries(
        BOREHOLE_CARD_IDS.map((id) => [id, Boolean(enabledCards[id])]),
      ) as Record<(typeof BOREHOLE_CARD_IDS)[number], boolean>,
      pumpType,
      casingGrade,
      tankSize,
      useCombo,
      userPickedComponents,
    }).toString()}&src=share`;

    try {
      if (navigator.share) {
        await navigator.share({ title: 'Borehole Budget Estimate', text: shareText, url: link });
        showSuccess('Estimate shared.');
        captureProductEvent('estimate_shared', { estimate: 'borehole', method: 'share_sheet', budget_band: getBudgetBand(budget) });
        return;
      }
      await navigator.clipboard.writeText(`${shareText}\n\n${link}`);
      showSuccess('Estimate summary copied to clipboard.');
      captureProductEvent('estimate_shared', { estimate: 'borehole', method: 'clipboard', budget_band: getBudgetBand(budget) });
    } catch {
      showError('Sharing was cancelled or unavailable.');
    }
  };

  // ── BOQ View ──────────────────────────────────────────────────────────────
  if (boqItems) {
    return (
      <div className="w-full max-w-5xl mx-auto animate-fade-in">
        <button
          onClick={() => setBoqItems(null)}
          className="explorer-back mb-6"
        >
          <CaretLeft size={16} weight="bold" aria-hidden="true" /> Back to Budget Explorer
        </button>
        <QuickBOQTable
          projectType="borehole"
          initialItems={boqItems}
          labor={labor}
          onLaborChange={setLabor}
          isContractor={isContractor}
          // buildAnswers carries configured:true and every component choice.
          // This call site used to inline its own five-field answer object, so
          // saving from the BOQ table persisted an estimate that recalculated
          // to a different casing grade and pump than the one on screen.
          answers={buildAnswers() as unknown as Record<string, unknown>}
          onSave={onSave ? (items, markupPct) => onSave(items, buildAnswers(), labor, markupPct) : undefined}
        />
      </div>
    );
  }

  // ── Card definitions ──────────────────────────────────────────────────────
  const cards: ComponentCard[] = [
    {
      id: 'drilling',
      label: 'Drilling',
      icon: <Gauge size={22} weight="duotone" />,
      enabled: enabledCards.drilling,
      cost: costs.drilling,
      description: getExtraDrillingMetres(depth) > 0
        ? `First ${P.drilling_package_depth_m} m package ($${P.drilling_package_40m}) + ${getExtraDrillingMetres(depth)} m × $${P.extra_drilling_per_m}/m. Includes ${P.drilling_package_casing_m} m casing, gravel pack, seal and the driller's fees`
        : `First ${P.drilling_package_depth_m} m package ($${P.drilling_package_40m}). Includes ${P.drilling_package_casing_m} m casing, gravel pack, seal and the driller's fees`,
    },
    {
      id: 'casing',
      label: 'Casing upgrade',
      icon: <Funnel size={22} weight="duotone" />,
      enabled: enabledCards.casing,
      cost: costs.casing,
      description: costs.casing > 0
        ? `The package's ${P.drilling_package_casing_m} m upgraded to PVC ${diameter} ${costs.casingLabel}`
        : `${P.drilling_package_casing_m} m of PVC 140mm Class 6 is in the drilling package. Extra metres are $${P.casing_upvc_140_c6}/m`,
    },
    {
      id: 'pump',
      label: 'Pump & Power',
      icon: <Lightning size={22} weight="duotone" />,
      enabled: enabledCards.pump,
      cost: costs.pump,
      description: pumpType === 'solar' ? `${costs.pumpDesc}: panels, pipes, cable and installation included` : costs.pumpDesc + ' + rising main + installation',
    },
    {
      id: 'tank',
      label: 'Water Storage',
      icon: <Drop size={22} weight="duotone" />,
      enabled: enabledCards.tank,
      cost: costs.tank,
      description: costs.tankDesc,
    },
    {
      id: 'services',
      label: 'Professional Services',
      icon: <ShieldCheck size={22} weight="duotone" />,
      enabled: enabledCards.services,
      cost: costs.services,
      description: 'Site survey, flushing, yield test, water quality test',
    },
    {
      id: 'permits',
      label: 'Permits & Compliance',
      icon: <CheckCircle size={22} weight="duotone" />,
      enabled: enabledCards.permits,
      cost: costs.permits,
      description: `ZINWA GW1 permit ($${P.zinwa_permit_gw1}) + council fee ($${locMeta.councilFee})`,
    },
    {
      id: 'transport',
      label: 'Transport',
      icon: <Truck size={22} weight="duotone" />,
      enabled: enabledCards.transport,
      cost: costs.transport,
      description: inHarareArea(location) ? 'Included in the drilling package in Harare' : TRANSPORT_NOTE,
    },
  ];

  function renderExplorer(results: React.ReactNode) {
    return <div className="budget-explorer w-full min-w-0 max-w-4xl mx-auto">
      {/* Back */}
      {onBack && (
        <button onClick={onBack} className="explorer-back mb-6">
          <CaretLeft size={16} weight="bold" aria-hidden="true" /> {backLabel}
        </button>
      )}

      {/* Budget and allocation */}
      <div className="rounded-xl border border-[var(--color-border-light)] bg-[var(--color-surface)] p-3 mb-6">

        <div className="min-w-0">
          <h2 className="text-[0.88rem] tracking-[0.08em] uppercase font-extrabold text-[var(--color-heading)] mb-3">Your budget</h2>
          <Input
            id="borehole-budget"
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={budgetInput}
            onChange={(event) => setBudgetInput(event.target.value)}
            aria-invalid={!!budgetError}
            aria-describedby={budgetNotice ? 'borehole-budget-notice' : undefined}
            label="AVAILABLE BUDGET (USD)"
            icon={/\$|USD/i.test(budgetInput) ? undefined : <span>$</span>}
            style={{ fontSize: 16, minHeight: 44 }}
          />

          {budget !== null && (
            <div className="explorer-grid grid grid-cols-2 gap-2 my-3 text-xs text-[var(--color-worksheet-detail)] [&>span]:rounded-xl [&>span]:border [&>span]:border-[var(--color-worksheet-track)] [&>span]:bg-[var(--color-surface-raised)] [&>span]:p-3 [&_strong]:block [&_strong]:text-base [&_strong]:text-[var(--color-heading)]">
              <span>
                <strong>{formatUsd(totalAllocated)}</strong> allocated
              </span>
              <span className={remaining >= 0 ? 'is-good' : 'is-over'}>
                <strong>{formatUsd(Math.abs(remaining))}</strong>{' '}
                {remaining >= 0 ? 'left' : 'over'}
              </span>
            </div>
          )}

          {budgetNotice && (
            <p
              id="borehole-budget-notice"
              role={budgetError ? 'alert' : undefined}
              className={`my-3 text-xs ${budgetError ? 'text-[var(--color-validation-text)]' : budgetNotice.tone === 'warn' ? 'text-[var(--color-allowance-label)]' : 'text-[var(--color-worksheet-caption)]'}`}
            >
              {budgetNotice.text}
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {[2000, 3000, 5000, 7500, 10000, 15000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setBudget(amt)}
                aria-pressed={budget === amt}
                style={{ minHeight: 44 }}
                className={`rounded-full border px-2.5 py-1.5 text-xs font-bold text-[var(--color-heading)] ${budget === amt ? 'border-[var(--color-choice-ring)]/65 bg-[var(--color-choice-fill)]/75' : 'border-[var(--color-worksheet-rule-strong)]/40 bg-[var(--color-surface-raised)]'}`}
              >
                {formatUsd(amt)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Config Row: Depth + Purpose + Location ───────────────────────────── */}
      <div className="explorer-grid grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {/* Depth slider */}
        <div className="explorer-card p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          <label className="block text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-2">Drilling Depth</label>
          <div className="text-3xl font-extrabold text-[var(--color-text)] mb-2">{depth}m</div>
          <input
            type="range"
            min={20}
            max={160}
            step={5}
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
            className="w-full accent-[var(--color-slider-thumb)]"
          />
          <div className="flex justify-between text-xs text-[var(--color-text-muted)] mt-1">
            <span>20m</span>
            <span>160m</span>
          </div>
          {depth < 40 && (
            <p className="text-xs text-[var(--color-allowance-value)] mt-2 font-medium">Below 40m may not reach the water table in many areas of Zimbabwe.</p>
          )}
        </div>

        {/* Purpose */}
        <div className="explorer-card p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          <label className="block text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-2">Purpose</label>
          <div className="flex flex-col gap-2">
            {[
              { id: 'domestic' as const, label: 'Domestic', desc: 'Home use, 140mm casing' },
              { id: 'commercial' as const, label: 'Commercial', desc: 'Farm/business, 180mm casing' },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => setPurpose(opt.id)}
                className={`choice-btn text-left p-2.5 rounded-lg border text-sm transition-none ${
                  purpose === opt.id ? 'is-selected border-[var(--color-accent)] bg-[var(--color-accent-bg)] text-[var(--color-choice-label)]' : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-choice-hover-edge)]'
                }`}
              >
                <span className="font-semibold">{opt.label}</span>
                <span className="block text-xs opacity-70">{opt.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Location */}
        <div className="explorer-card p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]">
          <label className="block text-xs font-bold text-[var(--color-text-secondary)] uppercase tracking-wider mb-2">Location</label>
          <select
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full p-2.5 rounded-lg border border-[var(--color-border)] text-sm font-medium text-[var(--color-worksheet-label)] bg-[var(--color-surface)] focus:border-[var(--color-accent)] focus:ring-1 focus:ring-[var(--color-accent)]/20 outline-none"
          >
            {Object.entries(LOCATION_DEFAULTS).map(([key, meta]: [string, { depth: number; councilFee: number }]) => (
              <option key={key} value={key}>
                {key.charAt(0).toUpperCase() + key.slice(1)} (avg {meta.depth}m)
              </option>
            ))}
          </select>
          <p className="text-xs text-[var(--color-text-muted)] mt-2">Average depth: {locMeta.depth}m · Council fee: ${locMeta.councilFee}</p>
        </div>
      </div>

      {results}
    </div>;
  }

  return renderExplorer(
    <>
      {/* ── Budget Progress Bar ──────────────────────────────────────────────── */}
      <div className="explorer-card mb-6 border border-[var(--color-worksheet-track)] p-3">
        <div className="flex justify-between text-sm mb-2">
          <span className="whitespace-nowrap tabular-nums font-semibold text-[var(--color-worksheet-label)]">{formatUsd(totalAllocated, { wholeDollars: true })} allocated</span>
          <span className={`font-semibold ${remaining >= 0 ? 'text-[var(--color-funded-value)]' : 'text-[var(--color-validation-text)]'}`}>
            {remaining >= 0 ? `${formatUsd(remaining, { wholeDollars: true })} remaining` : `${formatUsd(Math.abs(remaining), { wholeDollars: true })} over budget`}
          </span>
        </div>
        {/* Over budget on an auto-fitted configuration means something specific:
            we already went as lean as a working borehole allows and it still
            does not fit. Saying so beats an unexplained red bar that looks like
            the user has over-specified something they could turn off. */}
        {fit.budgetTooLow && !userPickedComponents && (
          <p className="mb-2 text-xs text-[var(--color-text-secondary)]">
            This is already the leanest working setup at {depth}m — a hand pump and
            standard casing. Reduce the depth or raise the budget to close the gap.
          </p>
        )}
        <div className="h-3 w-full bg-[var(--color-border-light)] rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-none duration-500 ease-out ${
              budgetPct > 100 ? 'bg-[var(--color-over-budget-indicator)]' : budgetPct > 90 ? 'bg-[var(--color-allowance-indicator)]' : 'bg-gradient-to-r from-[var(--color-accent)] to-[var(--color-funded-gradient)]'
            }`}
            style={{ width: `${Math.min(budgetPct, 100)}%` }}
          />
        </div>
        <div className="flex justify-between text-xs text-[var(--color-text-muted)] mt-1">
          <span>$0</span>
          <span>{formatUsd(budget)}</span>
        </div>
      </div>

      <div className="explorer-card p-5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-sm mb-6">
        <h4 className="font-bold text-[var(--color-text)] mb-4 flex items-center gap-2">
          <CheckCircle size={20} weight="fill" className="text-[var(--color-link)]" />
          Your Borehole Summary
        </h4>
        <div className="explorer-grid explorer-summary-grid grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
          {[
            { label: 'Depth', value: `${depth}m`, show: enabledCards.drilling },
            { label: 'Casing', value: `${diameter} ${getCasingLabel(casingGrade).split(' — ')[0]}`, show: enabledCards.casing },
            { label: 'Pump', value: pumpType.charAt(0).toUpperCase() + pumpType.slice(1), show: enabledCards.pump },
            { label: 'Tank', value: tankSize === 'none' ? 'None' : formatQuantity(Number(tankSize), 'L'), show: enabledCards.tank },
            { label: 'Location', value: location.charAt(0).toUpperCase() + location.slice(1), show: true },
            { label: 'Purpose', value: purpose.charAt(0).toUpperCase() + purpose.slice(1), show: true },
          ]
            .filter((r) => r.show)
            .map((row) => (
              <div key={row.label} className="flex justify-between p-2.5 rounded-lg bg-[var(--color-worksheet-row)]">
                <span className="text-[var(--color-text-secondary)]">{row.label}</span>
                <strong className="text-[var(--color-text)]">{row.value}</strong>
              </div>
            ))}
        </div>

        {/* Assumptions */}
        <div className="mt-4 p-3 rounded-lg bg-[var(--color-accent-bg)]/50 border border-[var(--color-choice-edge-soft)]/50">
          <p className="text-xs font-semibold text-[var(--color-choice-label)] mb-1">Assumptions</p>
          <ul className="text-xs text-[var(--color-link-strong)] space-y-0.5">
            <li>Prices: Zimbabwe market, October 2026</li>
            <li>Drilling: ${P.drilling_package_40m} for the first {P.drilling_package_depth_m} m (drillers quote $700–1,000), then ${P.extra_drilling_per_m}/m. Includes {P.drilling_package_casing_m} m of casing and the driller&apos;s fees</li>
            <li>Extra casing: ${P.casing_upvc_140_c6}/m or more beyond the {P.drilling_package_casing_m} m included</li>
            <li>Outside Harare: usually $100–200 more, mostly transport</li>
            <li>Solar packages: pump, panels, controller, pipes, cable and installation</li>
            <li>Every price can be changed in the full BOQ</li>
            {!enabledCards.permits && <li className="text-[var(--color-allowance-label)] font-semibold">Permits disabled — ZINWA permit is legally required</li>}
          </ul>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--color-border-light)] bg-[var(--color-surface)] p-3 mb-6">
        <h2 className="text-[0.88rem] tracking-[0.08em] uppercase font-extrabold text-[var(--color-heading)] mb-4">Where the money goes</h2>
        <CostDonut hideEmpty slices={cards.filter((card) => card.enabled).map((card, index) => ({ label: card.label, value: card.cost, color: estimateSeriesColors[index % estimateSeriesColors.length] }))} />
      </div>

      {/* ── Component Cards ──────────────────────────────────────────────────── */}
      <div className="space-y-3 mb-8">
        {cards.map((card) => {
          const isExpanded = expandedCard === card.id;
          const hasOptions = ['pump', 'casing', 'tank'].includes(card.id);

          return (
            <div
              key={card.id}
              className={`explorer-card rounded-2xl border transition-none duration-200 overflow-hidden ${
                card.enabled ? 'border-[var(--color-choice-edge)] bg-[var(--color-surface)] shadow-sm' : 'border-[var(--color-border)] bg-[var(--color-worksheet-row)]/50'
              }`}
            >
              {/* Header */}
              <div className="flex items-center gap-3 p-4">
                <Switch
                    checked={Boolean(card.enabled)}
                    label={`Include ${card.label}`}
                    onCheckedChange={(checked) => setCardEnabled(card.id, checked)}
                />
                <div className={`flex-shrink-0 ${card.enabled ? 'text-[var(--color-link)]' : 'text-[var(--color-text-muted)]'}`}>{card.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className={`font-semibold text-sm ${card.enabled ? 'text-[var(--color-text)]' : 'text-[var(--color-text-secondary)]'}`}>{card.label}</span>
                    <span className={`text-lg font-bold tabular-nums ${card.enabled ? 'text-[var(--color-text)]' : 'text-[var(--color-text-muted)]'}`}>
                      {formatUsd(card.cost, { wholeDollars: true })}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--color-text-secondary)] mt-0.5 truncate">{card.description}</p>
                </div>
                {hasOptions && card.enabled && (
                  <button type="button" aria-label={`Options for ${card.label}`} aria-expanded={isExpanded} onClick={() => toggleExpand(card.id)} className="p-1.5 rounded-lg hover:bg-[var(--color-border-light)] text-[var(--color-text-muted)] hover:text-[var(--color-link)] transition-none flex-shrink-0">
                    {isExpanded ? <CaretUp size={16} /> : <CaretDown size={16} />}
                  </button>
                )}
              </div>

              {/* Expanded options */}
              <AnimatePresence>
                {isExpanded && card.enabled && (
                  <div
                    className="overflow-hidden"
                  >
                    <div className="px-4 pb-4 pt-1 border-t border-[var(--color-border-light)]">
                      {/* Pump picker */}
                      {card.id === 'pump' && (
                        <div className="explorer-grid grid grid-cols-2 gap-2">
                          {([
                            { id: 'solar' as PumpType, label: 'Solar', desc: 'Pump + panels + controller + frame', tier: 'recommended' },
                            { id: 'hybrid' as PumpType, label: 'Hybrid AC/DC', desc: 'Auto-switches between solar & ZESA grid', tier: 'mid' },
                            { id: 'electric' as PumpType, label: 'Electric', desc: 'Requires ZESA grid or generator power', tier: 'budget' },
                            { id: 'hand' as PumpType, label: 'Hand Pump', desc: 'Afridev — no electricity needed', tier: 'basic' },
                          ]).map((opt) => {
                            const p = { price: getPumpSetCost(opt.id, depth, purpose) };
                            return (
                              <button
                                key={opt.id}
                                onClick={() => { setUserPickedComponents(true); setPumpType(opt.id); }}
                                className={`choice-btn flex flex-col items-start p-3 rounded-xl border text-left text-sm transition-none ${
                                  pumpType === opt.id ? 'is-selected border-[var(--color-accent)] bg-[var(--color-accent-bg)] ring-1 ring-[var(--color-accent)]/20' : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-choice-hover-edge)]'
                                }`}
                              >
                                <div className="flex w-full items-center justify-between">
                                  <span className="font-semibold text-[var(--color-text)]">{opt.label}</span>
                                  <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                    opt.tier === 'recommended' ? 'bg-[var(--color-recommended-bg)] text-[var(--color-recommended-text)]' : opt.tier === 'basic' ? 'bg-[var(--color-border-light)] text-[var(--color-text-secondary)]' : 'bg-[var(--color-choice-fill)] text-[var(--color-link-strong)]'
                                  }`}>{opt.tier}</span>
                                </div>
                                <span className="text-xs text-[var(--color-text-secondary)] mt-1">{opt.desc}</span>
                                <span className="whitespace-nowrap tabular-nums text-xs font-medium text-[var(--color-text-secondary)] mt-1">{formatUsd(p.price)} for {depth}m depth</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Casing picker */}
                      {card.id === 'casing' && (
                        <div className="explorer-grid grid grid-cols-3 gap-2">
                          {([
                            { id: 'class_6' as CasingGrade, label: 'Class 6', desc: 'Standard residential' },
                            { id: 'class_9' as CasingGrade, label: 'Class 9', desc: 'Mid-grade durability' },
                            { id: 'class_10' as CasingGrade, label: 'Class 10', desc: 'Premium / deep wells' },
                          ]).map((opt) => {
                            const price = getCasingExtras(opt.id, diameter).total;
                            return (
                              <button
                                key={opt.id}
                                onClick={() => { setUserPickedComponents(true); setCasingGrade(opt.id); }}
                                className={`choice-btn flex flex-col items-start p-3 rounded-xl border text-left text-sm transition-none ${
                                  casingGrade === opt.id ? 'is-selected border-[var(--color-accent)] bg-[var(--color-accent-bg)] ring-1 ring-[var(--color-accent)]/20' : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-choice-hover-edge)]'
                                }`}
                              >
                                <span className="font-semibold text-[var(--color-text)]">{opt.label}</span>
                                <span className="text-xs text-[var(--color-text-secondary)]">{opt.desc}</span>
                                <span className="text-xs font-medium text-[var(--color-text-secondary)] mt-1">{price > 0 ? `+$${Math.round(price)} on the ${P.drilling_package_casing_m} m` : 'In the package'}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Tank picker */}
                      {card.id === 'tank' && (
                        <div className="space-y-3">
                          <div className="explorer-grid grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {([
                              { id: '2000' as TankSize, label: '2,000L' },
                              { id: '2500' as TankSize, label: '2,500L' },
                              { id: '5000' as TankSize, label: '5,000L' },
                              { id: '10000' as TankSize, label: '10,000L' },
                            ]).map((opt) => {
                              const t = getTankCost(opt.id, useCombo);
                              return (
                                <button
                                  key={opt.id}
                                  onClick={() => { setUserPickedComponents(true); setTankSize(opt.id); }}
                                  className={`choice-btn flex flex-col items-center p-3 rounded-xl border text-sm transition-none ${
                                    tankSize === opt.id ? 'is-selected border-[var(--color-accent)] bg-[var(--color-accent-bg)] ring-1 ring-[var(--color-accent)]/20' : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-choice-hover-edge)]'
                                  }`}
                                >
                                  <span className="font-semibold text-[var(--color-text)]">{opt.label}</span>
                                  <span className="whitespace-nowrap tabular-nums text-xs font-medium text-[var(--color-text-secondary)]">{formatUsd(t.cost)}</span>
                                </button>
                              );
                            })}
                          </div>
                          {(tankSize === '5000' || tankSize === '10000') && (
                            <label className="flex items-center gap-2 p-3 rounded-lg bg-[var(--color-funded-bg)] border border-[var(--color-funded-border-soft)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={useCombo}
                                onChange={(e) => { setUserPickedComponents(true); setUseCombo(e.target.checked); }}
                                className="w-4 h-4 rounded border-[var(--color-border-dark)] text-[var(--color-link)] focus:ring-[var(--color-accent)]"
                              />
                              <span className="text-sm text-[var(--color-funded-detail)] font-medium">Use combo package (tank + stand bundled — saves ~$200)</span>
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* ── System Summary ───────────────────────────────────────────────────── */}

      {/* ── Warnings ─────────────────────────────────────────────────────────── */}
      {depth < 40 && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-[var(--color-allowance-bg)] border border-[var(--color-allowance-border)] mb-6">
          <Warning size={18} className="flex-shrink-0 mt-0.5 text-[var(--color-allowance-value)]" />
          <div className="text-sm text-[var(--color-allowance-detail)]">
            <strong>Depth below 40m.</strong> Most Zimbabwe locations require at least 40m to reliably hit the water table. Shallower boreholes risk dry holes or low yield.
          </div>
        </div>
      )}

      {!enabledCards.permits && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-[var(--color-allowance-bg)] border border-[var(--color-allowance-border)] mb-6">
          <Warning size={18} className="flex-shrink-0 mt-0.5 text-[var(--color-allowance-value)]" />
          <div className="text-sm text-[var(--color-allowance-detail)]">
            <strong>ZINWA permit is legally required.</strong> Drilling without a permit can result in a $2,000 penalty. Budget at least ${P.zinwa_permit_gw1 + locMeta.councilFee} for permits.
          </div>
        </div>
      )}

      {budget < 2000 && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-[var(--color-allowance-bg)] border border-[var(--color-allowance-border)] mb-6">
          <Warning size={18} className="flex-shrink-0 mt-0.5 text-[var(--color-allowance-value)]" />
          <div className="text-sm text-[var(--color-allowance-detail)]">
            <strong>Budget below $2,000.</strong> A basic borehole (drilling + casing + hand pump) typically starts around $2,000-$2,500 in Zimbabwe.
          </div>
        </div>
      )}

      {/* ZESA tip for electric pumps */}
      {pumpType === 'electric' && enabledCards.pump && (
        <div className="flex items-start gap-3 p-4 rounded-xl bg-[var(--color-choice-wash)] border border-[var(--color-choice-edge-soft)] mb-6">
          <Info size={18} className="flex-shrink-0 mt-0.5 text-[var(--color-link)]" />
          <div className="text-sm text-[var(--color-choice-label)]">
            <strong>Electric pump selected.</strong> Ensure you have reliable ZESA power or a generator. Consider hybrid if power is intermittent — it auto-switches between solar and grid.
          </div>
        </div>
      )}

      {/* ── Action Buttons ───────────────────────────────────────────────────── */}
      {/* Same three actions, same order and labels as the house and solar budget
          tabs — see the note in quick-budget/QuickBudgetClient.tsx. */}
      <div className="explorer-actions flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-6 border-t border-[var(--color-border)]">
        <Button
          variant="primary"
          icon={<FloppyDisk size={16} />}
          onClick={handleSaveProject}
          loading={isSaving}
          disabled={!onSave || totalAllocated === 0}
        >
          Save Project
        </Button>
        <Button variant="secondary" icon={<ShareNetwork size={16} />} onClick={handleShare} className="bg-[var(--color-surface)]">
          Share
        </Button>
        <Button
          variant="secondary"
          icon={<FileText size={16} />}
          onClick={generateBOQ}
          disabled={totalAllocated === 0}
          className="bg-[var(--color-surface)]"
        >
          Generate BOQ
        </Button>
      </div>
    </>
  );
}
