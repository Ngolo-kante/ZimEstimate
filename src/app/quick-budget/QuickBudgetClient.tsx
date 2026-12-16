'use client';

import { savingsGap } from '@/lib/estimators/savingsGap';
import Switch from '@/components/ui/Switch';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import MainLayout from '@/components/layout/MainLayout';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { displayCoverage, estimateStageReach, fundingLabels, isPricedLine, stageStatusFromParams, stageStatusToParams, type StageId, type StageReachResult, type StageStatus, typicalRoomCount } from '@/lib/estimators/stageBudgetEstimator';
import { addLaterFromParam, addLaterItemFor, type AddLaterId } from '@/lib/estimators/addLater';
import { HOUSE_DEFAULTS, HOUSE_PROFILES, HOUSE_BRICKS, HOUSE_BRICK_LABELS, HOUSE_FLOORS, HOUSE_FLOOR_LABELS, floorsFromParam, type HouseFloors, brickFromParam, defaultBrickFor, type HouseBrick, type HouseLocation } from '@/lib/estimators/houseBudgetOptions';
import { generateBOQFromBasics, ManualBuilderConfig } from '@/lib/calculations';
import { useAuth } from '@/components/providers/AuthProvider';
import { useToast } from '@/components/ui/Toast';
import { createProject, saveProjectWithItems } from '@/lib/services/projects';
import { setCreatedProjectSnapshot, setOptimisticProjectCard } from '@/lib/projectCreationCache';
import { createQuickBOQ } from '@/lib/services/quickBoq';
import FindContractorCTA from '@/components/contractors/FindContractorCTA';
import StageReachList from '@/components/quick-budget/StageReachList';
import type { BOQItem, LaborConfig } from '@/lib/quick-projects/engine/types';
import dynamic from 'next/dynamic';
import { loadPdfExport, PDF_LOAD_ERROR } from '@/lib/loadPdfExport';
import CostDonut, { COST_COLORS } from '@/components/ui/CostDonut';
import RoofProfileIcon from '@/components/ui/RoofProfileIcon';
import RoofShapeIcon from '@/components/ui/RoofShapeIcon';
import type { LaborRates } from '@/lib/calculations/laborSubstages';
import type { GeneratedBOQItem } from '@/lib/vision/types';
import type { ProjectScope } from '@/lib/database.types';
import { boqStage } from '@/lib/boqPresentation';
import { formatUsd as formatExactUsd } from '@/lib/format';
import { formatScopeLabel } from '@/lib/projects/projectList';
import { COUNCIL_TARIFF, councilFeesTotal } from '@/lib/projectFees';
import { DEFAULT_ROOF_COVERING, DEFAULT_ROOF_SHAPE, ROOF_COVERINGS, ROOF_SHAPES, type RoofCovering, type RoofShape } from '@/lib/calculations/roofingOptions';
import { captureProductEvent, getBudgetBand, recordSharedLinkArrival } from '@/lib/productAnalytics';
import {
  Check,
  House,
  SunHorizon,
  Drop,
  Rows,
  GridFour,
  ShareNetwork,
  FloppyDisk,
  FileText,
  HouseLine,
  MapPin,
  Storefront,
} from '@phosphor-icons/react';

const locationOptions = [
  {
    id: 'urban',
    label: 'Urban',
    hint: 'City rates, better supplier access.',
    icon: Storefront,
  },
  {
    id: 'peri-urban',
    label: 'Peri-Urban',
    hint: 'Farm bricks are common; sand and stone at city prices.',
    icon: HouseLine,
  },
  {
    id: 'rural',
    label: 'Rural',
    hint: 'Farm bricks, and sand, stone and cement at delivered rural prices (small loads cost 3–4 times city bulk).',
    icon: MapPin,
  },
] as const;

/* The other tabs load when opened. Most visits come from house-budget ads, and
   solar and borehole bring their own catalogues and BOQ editor. The placeholder
   keeps the panel's height so the page does not jump when the tab arrives. */
const explorerLoading = () => (
  <p className="explorer-loading" role="status">Loading this budget…</p>
);
const SolarBudgetExplorer = dynamic(() => import('@/components/quick-projects/SolarBudgetExplorer'), { loading: explorerLoading });
const BoreholeBudgetExplorer = dynamic(() => import('@/components/quick-projects/BoreholeBudgetExplorer'), { loading: explorerLoading });
const BudgetFitTab = dynamic(() => import('@/components/quick-projects/BudgetFitTab'), { loading: explorerLoading });

const profileOptions = [
  {
    id: 'standard',
    label: 'Standard Build',
    hint: 'Normal wall heights and stronger cement profile.',
    config: HOUSE_PROFILES.standard,
  },
  {
    id: 'economy',
    label: 'Economy Build',
    hint: 'Leaner assumptions to stretch early budget.',
    config: HOUSE_PROFILES.economy,
  },
] as const;

function houseCoverage(estimate: StageReachResult) {
  const percent = displayCoverage(estimate.coveragePercent);
  if (estimate.funding === 'quotes') {
    const coverage = estimate.estimatedTotalUsd ? ` · ${percent}% of priced work covered` : '';
    return `Priced subtotal ${formatExactUsd(estimate.estimatedTotalUsd)}${coverage}. Add from your quote · ${estimate.quotes.join(', ')}`;
  }
  if (estimate.funding === 'short') return `${percent}% of selected costs covered`;
  return fundingLabels[estimate.funding];
}

/** Save and export the full cost of the chosen work, including deferred extras. */
export function houseBudgetPayload(estimate: StageReachResult, detailedItems: GeneratedBOQItem[]) {
  const included = estimate.rows.filter(row => row.status === 'build');
  // The calculator groups services under finishing. Projects store them separately.
  const stages = included.flatMap(row => row.id === 'finishing' ? ['finishing', 'services'] : [row.id]);
  const scope: ProjectScope = stages.length === 1 ? included[0].id : 'entire_house';
  const project = {
    scope,
    selected_stages: included.length === estimate.rows.length ? null : stages,
    budget_target_usd: estimate.budgetUsd,
    description: `Budget check · ${formatExactUsd(estimate.budgetUsd)} budget. ${houseCoverage(estimate)}.`,
  };
  const items = detailedItems.filter(item => stages.includes(boqStage(item.category)));
  const totals = items.reduce(
    (acc, item) => {
      if (isPricedLine(item)) acc.usd += item.totalUsd;
      acc.zwg += item.totalZwg || 0;
      return acc;
    },
    { usd: 0, zwg: 0 }
  );
  return { project, items, totals };
}

export default function QuickBudgetPage() {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { success: showSuccess, error: showError, info: showInfo } = useToast();
  // Starts empty: a budget arrives from the link (the home page passes what
  // was typed there) or the person types or taps one. A pre-filled $15,000
  // looked like an answer nobody had given.
  const [savings, setSavings] = useState('');
  const [baseline, setBaseline] = useState<{ total: number; choices: Record<string, string> } | null>(null);
  const [budgetInput, setBudgetInput] = useState('');
  const [floorAreaInput, setFloorAreaInput] = useState(String(HOUSE_DEFAULTS.area));
  const [locationType, setLocationType] = useState<(typeof locationOptions)[number]['id']>(HOUSE_DEFAULTS.location);
  const [brickType, setBrickType] = useState<HouseBrick>(defaultBrickFor(HOUSE_DEFAULTS.location));
  // Once someone picks a brick, changing the area no longer changes it.
  const [brickChosen, setBrickChosen] = useState(false);
  const [storeys, setStoreys] = useState<HouseFloors>(1);
  const [roofCovering, setRoofCovering] = useState<RoofCovering>(DEFAULT_ROOF_COVERING);
  const [roofShape, setRoofShape] = useState<RoofShape>(DEFAULT_ROOF_SHAPE);
  // On by default: a house needs builders, and a materials-only figure made
  // budgets look further along than they are.
  const [includeLabor, setIncludeLabor] = useState(true);
  const laborRates = useMemo<LaborRates>(() => ({}), []);
  // Stages already built, or left for later, are not paid for from this budget.
  const [addLater, setAddLater] = useState<AddLaterId[]>([]);
  const [stageStatus, setStageStatus] = useState<Partial<Record<StageId, StageStatus>>>({});
  const [buildProfile, setBuildProfile] = useState<(typeof profileOptions)[number]['id']>(HOUSE_DEFAULTS.profile);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isGeneratingBOQ, setIsGeneratingBOQ] = useState(false);
  // Which budget the user is checking. The house estimator was the only one
  // reachable from here, while the solar and borehole explorers were buried
  // inside their quick-project wizards.
  const [budgetMode, setBudgetMode] = useState<'house' | 'solar' | 'borehole' | 'fencing' | 'paving'>('house');
  const [fitVariant, setFitVariant] = useState<string | null>(null);

  // Restore inputs from the query string. Serves two paths: the home hero
  // handing its typed budget over via ?budget=, and returning from sign-in
  // after pressing Save, which round-trips every input so the estimate the
  // user built is still there rather than reset to defaults.
  // Read via window.location rather than useSearchParams to avoid wrapping the
  // whole page in the Suspense boundary Next requires for that hook.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    const budgetRaw = params.get('budget');
    if (budgetRaw) {
      const value = Number(budgetRaw.replace(/,/g, ''));
      if (Number.isFinite(value) && value > 0) setBudgetInput(String(value));
    }

    const areaRaw = params.get('area');
    if (areaRaw) {
      const value = Number(areaRaw.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(value) && value > 0) setFloorAreaInput(String(value));
    }

    const loc = params.get('loc');
    if (locationOptions.some((option) => option.id === loc)) {
      setLocationType(loc as (typeof locationOptions)[number]['id']);
    }
    const restoredLocation = (locationOptions.some((option) => option.id === loc) ? loc : HOUSE_DEFAULTS.location) as HouseLocation;
    setBrickType(brickFromParam(params.get('brick'), restoredLocation));
    if (params.get('brick')) setBrickChosen(true);
    setStoreys(floorsFromParam(params.get('floors')));

    const roof = params.get('roof');
    if (roof && roof in ROOF_COVERINGS) setRoofCovering(roof as RoofCovering);
    const shape = params.get('shape');
    if (shape && shape in ROOF_SHAPES) setRoofShape(shape as RoofShape);
    if (params.get('labour') === '0') setIncludeLabor(false);
    setStageStatus(stageStatusFromParams(params));
    setAddLater(addLaterFromParam(params.get('add')));

    const profile = params.get('profile');
    if (profileOptions.some((option) => option.id === profile)) {
      setBuildProfile(profile as (typeof profileOptions)[number]['id']);
    }

    // Solar and borehole send the user through sign-in with ?mode=, so Save
    // returns them to the tab they pressed it on rather than the house tab.
    const mode = params.get('mode');
    // Every tab can be linked to — the "Start an estimate" page links straight
    // to each budget check, and fencing and paving used to fall back to house.
    if (mode === 'solar' || mode === 'borehole' || mode === 'fencing' || mode === 'paving') setBudgetMode(mode);
    // Fencing and paving come back from sign-in with their fence or paving type.
    setFitVariant(params.get('fit'));

    // Someone opened a shared estimate. Held until they answer the consent
    // banner — see recordSharedLinkArrival.
    if (params.get('src') === 'share') {
      recordSharedLinkArrival(mode === 'solar' || mode === 'borehole' ? mode : 'house');
    }
  }, []);

  const parsedBudget = Number(budgetInput.replace(/,/g, ''));
  const parsedArea = Number(floorAreaInput.replace(/,/g, ''));

  const estimatorErrors = {
    budget: !budgetInput || !Number.isFinite(parsedBudget) || parsedBudget <= 0
      ? 'Enter a valid budget amount in USD.'
      : '',
    area: !floorAreaInput || !Number.isFinite(parsedArea) || parsedArea <= 0
      ? 'Enter a valid floor area in m².'
      : '',
  };

  const selectedProfile = useMemo(
    () => profileOptions.find((option) => option.id === buildProfile) ?? profileOptions[0],
    [buildProfile]
  );

  const manualBuilderConfig = useMemo<ManualBuilderConfig | null>(() => {
    if (estimatorErrors.budget || estimatorErrors.area) return null;
    const roomCount = typicalRoomCount(parsedArea);
    return {
      floorArea: parsedArea,
      storeys,
      roomCount,
      wallHeight: selectedProfile.config.wallHeightM,
      brickTypes: [brickType],
      cementTypes: [selectedProfile.config.cementType],
      scope: 'full_house',
      includeLabor,
      laborRates,
      locationType,
      roofCovering,
      roofShape,
    };
  }, [estimatorErrors.area, estimatorErrors.budget, locationType, brickType, storeys, roofCovering, roofShape, includeLabor, laborRates, parsedArea, selectedProfile.config.cementType, selectedProfile.config.wallHeightM]);

  const detailedItems = useMemo(() => {
    if (!manualBuilderConfig) return [];
    return generateBOQFromBasics(manualBuilderConfig);
  }, [manualBuilderConfig]);

  const stageEstimate = useMemo(() => {
    if (estimatorErrors.budget || estimatorErrors.area) return null;
    return estimateStageReach({
      budgetUsd: parsedBudget,
      floorAreaM2: parsedArea,
      storeys,
      locationType,
      brickTypes: [brickType],
      roofCovering,
      roofShape,
      includeLabor,
      laborRates,
      stageStatus,
      addLater,
      wallHeightM: selectedProfile.config.wallHeightM,
      cementTypes: [selectedProfile.config.cementType],
    });
  }, [
    estimatorErrors.area,
    estimatorErrors.budget,
    locationType,
    brickType,
    storeys,
    roofCovering,
    roofShape,
    includeLabor,
    laborRates,
    stageStatus,
    addLater,
    parsedArea,
    parsedBudget,
    selectedProfile.config.cementType,
    selectedProfile.config.wallHeightM,
  ]);

  const houseBOQ = useMemo(() => stageEstimate ? houseBudgetPayload(stageEstimate, detailedItems) : null,
    [stageEstimate, detailedItems]);

  const nextLockedStage = useMemo(() => {
    if (!stageEstimate) return null;
    return stageEstimate.rows.find((stage) => stage.status === 'build' && stage.cumulativeCostUsd > stageEstimate.budgetUsd) ?? null;
  }, [stageEstimate]);

  const locationLabel = useMemo(() => {
    return locationOptions.find((option) => option.id === locationType)?.label ?? 'Urban';
  }, [locationType]);

  const councilFees = useMemo(() => {
    const floorArea = Number(floorAreaInput) || 0;
    return {
      low: councilFeesTotal({ floorArea, density: 'low', doubleStorey: storeys === 2 }),
      high: councilFeesTotal({ floorArea, density: 'high', doubleStorey: storeys === 2 }),
    };
  }, [floorAreaInput, storeys]);
  const gap = nextLockedStage && stageEstimate
    ? Math.max(0, nextLockedStage.cumulativeCostUsd - stageEstimate.budgetUsd)
    : 0;
  const remaining = savingsGap(gap, savings);
  const choices: Record<string, string> = {
    Area: parsedArea + ' m²',
    Floors: HOUSE_FLOOR_LABELS[storeys],
    Location: locationLabel,
    Build: selectedProfile.label,
    Bricks: HOUSE_BRICK_LABELS[brickType],
    Shape: ROOF_SHAPES[roofShape].label,
    Covering: ROOF_COVERINGS[roofCovering].label,
    Labour: includeLabor ? 'Included' : 'Excluded',
    Stages: stageEstimate?.rows.filter(row => row.status === 'build').map(row => row.label).join(', ') || 'None',
    Extras: stageEstimate?.addLater.filter(item => item.included).map(item => item.label).join(', ') || 'None',
  };
  const changedChoices = Object.keys(choices).filter(key => baseline && choices[key] !== baseline.choices[key]);
  const difference = stageEstimate && baseline ? Math.round(stageEstimate.estimatedTotalUsd) - Math.round(baseline.total) : 0;
  const overallPercent = stageEstimate ? displayCoverage(stageEstimate.coveragePercent) : 0;
  const needsQuotes = stageEstimate?.funding === 'quotes';
  const deferredQuotes = stageEstimate?.addLater.some(item => !item.included && item.quotes.length > 0);
  const currentStages = stageEstimate?.rows.filter(stage => stage.status === 'build' && !stage.deferred) ?? [];
  const buildStageCount = currentStages.length;
  const affordableStageCount = currentStages.filter(stage => stage.affordable).length;
  const partialScope = stageEstimate?.rows.some(row => row.status !== 'build');
  const subtotalLabel = needsQuotes ? 'Priced subtotal'
    : !includeLabor ? 'Materials only'
    : partialScope ? 'Selected work'
    : stageEstimate?.addLater.some(item => !item.included) ? 'To move in' : 'Full build';
  const currentMaterials = useMemo(() => detailedItems.filter(item => {
    const extra = addLaterItemFor(item);
    return !extra || addLater.includes(extra);
  }), [detailedItems, addLater]);
  const setStatus = (id: StageId, status: StageStatus) =>
    setStageStatus((current) => {
      const next = { ...current, [id]: status };
      if (status === 'build') delete next[id];
      return next;
    });

  const coverageTone = useMemo(() => {
    if (!stageEstimate || stageEstimate.funding === 'deferred') return 'idle';
    if (stageEstimate.funding === 'quotes') return 'quotes';
    if (overallPercent === 100) return 'secure';
    if (overallPercent >= 55) return 'balanced';
    return 'fragile';
  }, [overallPercent, stageEstimate]);

  const coverageLabel = useMemo(() => {
    if (!stageEstimate) return 'Waiting for inputs';
    if (stageEstimate.funding !== 'short') return fundingLabels[stageEstimate.funding];
    if (overallPercent >= 70) return 'Strong partial coverage';
    if (overallPercent >= 45) return 'Early-stage funding';
    return 'Insufficient funding';
  }, [overallPercent, stageEstimate]);

  const formatUsd = (amount: number) => `$${Math.round(amount).toLocaleString()}`;

  const handleSaveProject = async () => {
    if (!houseBOQ) {
      showError('Complete valid inputs first to save this estimate.');
      return;
    }

    if (!isAuthenticated) {
      // Carry the inputs through the sign-in round trip. Without them the user
      // returns to a reset form and has to rebuild the estimate they just made.
      const restore = new URLSearchParams({
        budget: String(parsedBudget),
        area: String(parsedArea),
        loc: locationType,
        brick: brickType,
        roof: roofCovering,
        shape: roofShape,
        labour: includeLabor ? '1' : '0',
        profile: buildProfile,
        ...(storeys === 2 ? { floors: '2' } : {}),
        ...stageStatusToParams(stageStatus),
        ...(addLater.length ? { add: addLater.join(',') } : {}),
      });
      showInfo('Please sign in to save this project.');
      router.push(`/auth/login?redirect=${encodeURIComponent(`/quick-budget?${restore}`)}`);
      return;
    }

    setIsSavingProject(true);
    try {
      const projectName = `Quick Budget ${parsedArea}m2`;
      const { project, error: createError } = await createProject({
        name: projectName,
        location: locationLabel,
        ...houseBOQ.project,
        labor_preference: includeLabor ? 'with_labor' : 'materials_only',
        soil_type: null,
        site_slope: null,
        geotech_report_uploaded: false,
        geotech_report_uploaded_at: null,
        geotech_report_document_id: null,
        geotech_analysis_mode: 'manual',
      });

      if (createError || !project) {
        showError(createError?.message || 'Failed to create project.');
        return;
      }

      const itemsPayload = houseBOQ.items.map((item, index) => ({
        material_id: item.materialId,
        material_name: item.materialName,
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        unit_price_usd: item.unitPriceUsd,
        unit_price_zwg: item.unitPriceZwg,
        notes: item.calculationNote,
        sort_order: index,
      }));

      const { project: savedProject, items: savedItems, error: saveError } = await saveProjectWithItems(
        project.id,
        {},
        itemsPayload
      );

      if (saveError || !savedProject) {
        showError(saveError?.message || 'Project was created, but BOQ items failed to save.');
        return;
      }

      setOptimisticProjectCard({
        id: savedProject.id,
        name: savedProject.name,
        location: savedProject.location || locationLabel,
        type: 'quick-budget',
      });
      setCreatedProjectSnapshot({
        project: savedProject,
        items: savedItems,
      });

      showSuccess('Project saved successfully.');
      captureProductEvent('estimate_saved', { estimate: 'house', budget_band: getBudgetBand(parsedBudget) });
      router.push(`/projects?saved=${savedProject.id}`);
    } catch (error) {
      console.error(error);
      showError('Failed to save project.');
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleShare = async () => {
    if (!stageEstimate) {
      showError('Run an estimate first before sharing.');
      return;
    }

    const shareText = [
      'ZimEstimate Quick Budget Check',
      `Budget: ${formatExactUsd(parsedBudget)}`,
      `Floor Area: ${parsedArea} m2`,
      `Location: ${locationLabel}`,
      includeLabor ? 'Materials and labour' : 'Materials only',
      houseCoverage(stageEstimate),
      ...(stageEstimate.reachableStageId ? [`Likely Reach: ${stageEstimate.reachableStageLabel}`] : []),
    ].join('\n');

    /* A link that rebuilds this estimate. It used to be window.location.href —
       the page's address with none of what was typed in it — so whoever
       opened the WhatsApp message got the default $15,000 estimate, not the
       one being shown to them. These are the parameters the page already
       restores on load. */
    const link = `${window.location.origin}/quick-budget?${new URLSearchParams({
      budget: String(parsedBudget),
      area: String(parsedArea),
      loc: locationType,
      brick: brickType,
      roof: roofCovering,
      shape: roofShape,
      labour: includeLabor ? '1' : '0',
      profile: buildProfile,
      ...(storeys === 2 ? { floors: '2' } : {}),
      ...stageStatusToParams(stageStatus),
      ...(addLater.length ? { add: addLater.join(',') } : {}),
      // Marks an arrival from a share, so it can be counted when opened.
      src: 'share',
    }).toString()}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Quick Budget Estimate',
          text: shareText,
          url: link,
        });
        showSuccess('Estimate shared.');
        captureProductEvent('estimate_shared', { estimate: 'house', method: 'share_sheet', budget_band: getBudgetBand(parsedBudget) });
        return;
      }

      await navigator.clipboard.writeText(`${shareText}\n\n${link}`);
      showSuccess('Estimate summary copied to clipboard.');
      captureProductEvent('estimate_shared', { estimate: 'house', method: 'clipboard', budget_band: getBudgetBand(parsedBudget) });
    } catch {
      showError('Sharing was cancelled or unavailable.');
    }
  };

  const handleGenerateBOQ = async () => {
    if (!houseBOQ || houseBOQ.items.length === 0) {
      showError('Complete valid inputs first to generate a BOQ.');
      return;
    }

    setIsGeneratingBOQ(true);
    try {
      // jsPDF is ~100 KB compressed — loaded on click rather than with the
      // page, for a button most visitors never press.
      const pdf = await loadPdfExport('budget_estimator');
      if (!pdf) {
        showError(PDF_LOAD_ERROR);
        return;
      }
      pdf.exportBOQToPDF(
        {
          projectName: `Detailed BOQ - ${parsedArea}m2${storeys === 2 ? ', double storey' : ''}`,
          source: 'Budget Estimator',
          location: locationLabel,
          totalArea: parsedArea,
          items: houseBOQ.items.map((item) => ({
            material_name: item.materialName,
            category: item.category,
            quantity: item.quantity,
            unit: item.unit,
            unit_price_usd: item.unitPriceUsd,
            unit_price_zwg: item.unitPriceZwg,
            note: item.calculationNote,
          })),
          totals: houseBOQ.totals,
          config: {
            scope: formatScopeLabel(houseBOQ.project),
            brickType,
            cementType: selectedProfile.config.cementType,
            includeLabor,
          },
        },
        'USD'
      );
      showSuccess('Detailed BOQ generated.');
    } catch (error) {
      console.error(error);
      showError('Failed to generate detailed BOQ.');
    } finally {
      setIsGeneratingBOQ(false);
    }
  };

  // Save Project on the solar and borehole tabs. Without an onSave the explorers
  // have nothing to save to, and their Save button used to be hidden entirely on
  // this page — which is why the three tabs disagreed about their action row.
  const saveQuickBudget = async (
    projectType: 'solar' | 'borehole' | 'fencing' | 'paving',
    boqItems: BOQItem[],
    answers: Record<string, unknown>,
    labor: LaborConfig,
    markupPct = 0,
    restore?: { budget: string; variant: string },
  ) => {
    if (!isAuthenticated) {
      // Same round trip as the house tab: come back to the tab they were on,
      // with the budget and fence or paving type they chose.
      showInfo('Please sign in to save this project.');
      const back = new URLSearchParams({ mode: projectType });
      if (restore) {
        back.set('budget', restore.budget);
        back.set('fit', restore.variant);
      }
      router.push(`/auth/login?redirect=${encodeURIComponent(`/quick-budget?${back}`)}`);
      return;
    }

    const { boq, error } = await createQuickBOQ({ projectType, answers, boqItems, labor, markupPct, currency: 'USD' });

    if (error) {
      showError(error.message || 'Failed to save estimate.');
      return;
    }

    captureProductEvent('estimate_saved', { estimate: projectType });

    // The sixth and last save path. It went to /projects/quick, a list that no
    // longer exists as its own page — every builder now finishes in the same
    // place, on the row it just created.
    router.push(boq ? `/projects?saved=${boq.id}` : '/projects');
  };

  return (
    <MainLayout fullWidth mobileNavy title="Budget Estimator">
      <div className="budget-checker-page">

        {/* What kind of budget? The house estimator used to be the whole page,
            with no sign that solar and borehole budgets existed at all. */}
        <nav className="budget-modes" aria-label="What are you budgeting for?">
          <div className="budget-modes__grid">
            {([
              { id: 'house', icon: House, title: 'House build', hint: 'How far your budget carries a full build, stage by stage.' },
              { id: 'solar', icon: SunHorizon, title: 'Solar system', hint: 'What panel, battery and inverter setup your budget buys.' },
              { id: 'borehole', icon: Drop, title: 'Borehole', hint: 'Drilling, casing and pump against what you have to spend.' },
              /* Fencing and paving answer the question from the other side —
                 how much you can buy — because their size is a choice. Septic
                 and water are deliberately absent: those are sized by what the
                 household needs, and inviting someone to buy "as much septic
                 tank as they can afford" would encourage under-sizing the one
                 thing that fails slowly and expensively. */
              { id: 'fencing', icon: Rows, title: 'Fencing', hint: 'How many metres of wall or fence your budget covers.' },
              { id: 'paving', icon: GridFour, title: 'Paving', hint: 'How much driveway or yard you can pave for the money.' },
            ] as const).map((mode) => {
              const Icon = mode.icon;
              const active = budgetMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBudgetMode(mode.id)}
                  className={`budget-mode-card${active ? ' is-active' : ''}`}
                  title={mode.hint}
                >
                  {active
                    ? <Check size={18} weight="bold" aria-hidden="true" />
                    : <Icon size={18} weight="duotone" aria-hidden="true" />}
                  <strong>{mode.title}</strong>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Every kind of budget sits on this one page under the same tabs, so
            switching between them never leaves the page or needs a "back". */}
        {budgetMode !== 'house' ? (
          <section className="explorer-panel">
            {budgetMode === 'solar' ? (
              <SolarBudgetExplorer
                onSave={(output) =>
                  saveQuickBudget('solar', output.boqItems ?? [], output.answers as unknown as Record<string, unknown>, output.labor, output.markupPct)
                }
              />
            ) : budgetMode === 'borehole' ? (
              <BoreholeBudgetExplorer
                onSave={(items, answers, labor, markupPct) => saveQuickBudget('borehole', items, answers, labor, markupPct)}
              />
            ) : (
              <BudgetFitTab
                // Fencing and paving share this component; without a key the
                // fence type carries over to paving, which has no such type.
                key={budgetMode}
                mode={budgetMode}
                initialBudget={budgetInput}
                initialVariant={fitVariant}
                onSave={(items, answers, labor, inputs) => saveQuickBudget(budgetMode, items, answers, labor, 0, inputs)}
              />
            )}
          </section>
        ) : (
        <section className="workspace-grid">
          <div className="control-panel">
            <div className="panel-card">
              <div className="section-head">
                <h2>Your budget</h2>
              </div>

              <div className="field">
                <label htmlFor="budget-input">Available Budget (USD)</label>
                <Input
                  id="budget-input"
                  type="number"
                  min="1"
                  step="1"
                  value={budgetInput}
                  onChange={(event) => setBudgetInput(event.target.value)}
                  placeholder="e.g. 15000"
                  error={(budgetInput && estimatorErrors.budget) || undefined}
                />
              </div>

              <div className="presets">
                {['10000', '15000', '25000', '40000'].map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`preset ${budgetInput === value ? 'active' : ''}`}
                    onClick={() => setBudgetInput(value)}
                  >
                    {formatUsd(Number(value))}
                  </button>
                ))}
              </div>

              <div className="field">
                <label htmlFor="area-input">Total floor area (m²)</label>
                <Input
                  id="area-input"
                  type="number"
                  min="1"
                  step="0.1"
                  value={floorAreaInput}
                  onChange={(event) => setFloorAreaInput(event.target.value)}
                  placeholder="e.g. 120"
                  error={estimatorErrors.area || undefined}
                />
              </div>
            </div>

            <div className="mobile-budget-headline" aria-live="polite" aria-atomic="true">
              {estimatorErrors.budget ? <p>Enter your budget to see how far it goes.</p>
                : estimatorErrors.area ? <p>Enter the floor area to see your estimate.</p>
                : stageEstimate ? <>
                  <div>
                    <strong>{formatUsd(stageEstimate.estimatedTotalUsd)} {needsQuotes ? 'priced subtotal' : 'estimated'}</strong>
                    <p>{stageEstimate.funding === 'short' ? `${overallPercent}% covered` : coverageLabel} · {includeLabor ? 'With labour' : 'Materials only'}</p>
                  </div>
                  <a href="#budget-results">View full results</a>
                </> : null}
            </div>

            <div className="panel-card">
              <div className="section-head">
                <h2>Roof</h2>
                <span>{ROOF_SHAPES[roofShape].label}, {ROOF_COVERINGS[roofCovering].label}</span>
              </div>
              <p className="roof-sub">Roof shape</p>
              <div className="roof-grid roof-shapes" role="group" aria-label="Roof shape">
                {(Object.entries(ROOF_SHAPES) as [RoofShape, (typeof ROOF_SHAPES)[RoofShape]][]).map(([id, option]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={roofShape === id}
                    className={`roof-choice ${roofShape === id ? 'selected' : ''}`}
                    onClick={() => setRoofShape(id)}
                    title={option.description}
                  >
                    {roofShape === id && <span className="selected-check" aria-hidden="true"><Check size={16} weight="bold" /></span>}
                    <RoofShapeIcon shape={id} className="roof-icon" />
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
              <p className="roof-sub">Roof covering</p>
              <div className="roof-grid" role="group" aria-label="Roof covering">
                {(Object.entries(ROOF_COVERINGS) as [RoofCovering, (typeof ROOF_COVERINGS)[RoofCovering]][]).map(([id, option]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={roofCovering === id}
                    className={`roof-choice ${roofCovering === id ? 'selected' : ''}`}
                    onClick={() => setRoofCovering(id)}
                    title={option.description}
                  >
                    {roofCovering === id && <span className="selected-check" aria-hidden="true"><Check size={16} weight="bold" /></span>}
                    <RoofProfileIcon covering={id} className="roof-icon" />
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <details className="panel-card assumptions">
              <summary>Assumptions
                <span>{includeLabor ? 'With labour' : 'Materials only'} · {locationLabel} · {HOUSE_FLOOR_LABELS[storeys]} · {HOUSE_BRICK_LABELS[brickType]} · {selectedProfile.label}</span>
              </summary>

              <div className="assumption">
                <span className="assumption-label">Labour</span>
                <div className="labour-row">
                  <Switch checked={includeLabor} label="Include labour" onCheckedChange={setIncludeLabor} />
                  <span className="labour-off">{includeLabor ? 'Labour included' : 'Materials only'}</span>
                </div>
                {includeLabor && (
                  <details className="labour-explain">
                    <summary>How labour is worked out</summary>
                    <p>
                      Priced the way builders quote: per m² of floor for building, plastering and roofing, per m² tiled, per metre of boundary wall; plumbing, electrical, painting and paving as a share of their materials.
                    </p>
                    {stageEstimate && stageEstimate.laborByTrade.length > 0 && (
                      <table>
                        <thead><tr><th scope="col">Trade</th><th scope="col">Rate</th><th scope="col">Labour</th><th scope="col">Per m² of floor</th></tr></thead>
                        <tbody>
                          {stageEstimate.laborByTrade.map((trade) => (
                            <tr key={trade.id}>
                              <th scope="row">{trade.label}</th>
                              <td>{trade.rateLabel}</td>
                              <td>{formatUsd(trade.usd)}</td>
                              <td>${trade.perM2.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    <p>Builders&apos; quotes vary widely: compare two or three.</p>
                  </details>
                )}
              </div>

              <div className="assumption">
                <span className="assumption-label">Location</span>
                <div className="segmented" role="group" aria-label="Location">
                  {locationOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={locationType === option.id}
                      className={locationType === option.id ? 'on' : ''}
                      onClick={() => {
                        setLocationType(option.id);
                        if (!brickChosen) setBrickType(defaultBrickFor(option.id));
                      }}
                      title={option.hint}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <small>{locationOptions.find((option) => option.id === locationType)?.hint}</small>
              </div>

              <div className="assumption">
                <span className="assumption-label">Floors</span>
                <div className="segmented" role="group" aria-label="Floors">
                  {HOUSE_FLOORS.map((floors) => (
                    <button
                      key={floors}
                      type="button"
                      aria-pressed={storeys === floors}
                      className={storeys === floors ? 'on' : ''}
                      onClick={() => setStoreys(floors)}
                    >
                      {HOUSE_FLOOR_LABELS[floors]}
                    </button>
                  ))}
                </div>
                {storeys === 2 && (
                  <small>We split your house size evenly over two floors and add a 150 mm first-floor slab and a staircase.</small>
                )}
              </div>

              <div className="assumption">
                <span className="assumption-label">Bricks</span>
                <div className="segmented" role="group" aria-label="Wall bricks">
                  {HOUSE_BRICKS.map((brick) => (
                    <button
                      key={brick}
                      type="button"
                      aria-pressed={brickType === brick}
                      className={brickType === brick ? 'on' : ''}
                      onClick={() => { setBrickType(brick); setBrickChosen(true); }}
                    >
                      {brickType === brick && <Check size={15} weight="bold" aria-hidden="true" />} {HOUSE_BRICK_LABELS[brick]}
                    </button>
                  ))}
                </div>
                <small>{brickType === 'farm'
                  ? 'Burnt locally and cheaper, about $45 per 1,000 delivered outside town. Check your council accepts them.'
                  : 'Fired clay bricks from city suppliers, what urban councils expect.'}</small>
              </div>

              <div className="assumption">
                <span className="assumption-label">Build</span>
                <div className="segmented" role="group" aria-label="Build profile">
                  {profileOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={buildProfile === option.id}
                      className={buildProfile === option.id ? 'on' : ''}
                      onClick={() => setBuildProfile(option.id)}
                      title={option.hint}
                    >
                      {option.label.replace(/ Build$/, '')}
                    </button>
                  ))}
                </div>
                <small>{selectedProfile.hint}</small>
              </div>
            </details>
          </div>

          <div className="results-panel" id="budget-results">
            {stageEstimate ? (
              <>
                <div className="result-top">
                  <div className="ring-col">
                  <div
                    className="coverage-ring"
                    style={{
                      background: `conic-gradient(var(--color-focus-ring) ${Math.max(0, Math.min(100, overallPercent))}%, color-mix(in srgb, var(--color-border-dark) 38%, transparent) ${Math.max(0, Math.min(100, overallPercent))}% 100%)`,
                    }}
                  >
                    <div>
                      <span>{needsQuotes ? 'Priced work' : 'Coverage'}</span>
                      <strong>{needsQuotes && !stageEstimate.estimatedTotalUsd ? '—' : `${overallPercent}%`}</strong>
                    </div>
                  </div>
                  <span className={`status-pill tone-${coverageTone}`}>{coverageLabel}</span>
                  </div>

                  <div className="result-stats">
                    <article className="move-in-total">
                      <span><HouseLine size={16} weight="duotone" aria-hidden="true" /> {subtotalLabel}</span>
                      <strong>{formatUsd(stageEstimate.estimatedTotalUsd)}</strong>
                      {stageEstimate.addLaterUsd > 0 && (
                        <small className="add-later-total">+ {formatUsd(stageEstimate.addLaterUsd)} to add later{deferredQuotes && ' plus quotes'}</small>
                      )}
                    </article>
                    <article>
                      <span>Stages covered</span>
                      <strong>{buildStageCount ? `${affordableStageCount} / ${buildStageCount}` : '—'}</strong>
                    </article>
                    {needsQuotes ? <article>
                      <span>Quotes needed</span>
                      <strong>{stageEstimate.quotes.length}</strong>
                    </article> : <article className={stageEstimate.budgetUsd >= stageEstimate.estimatedTotalUsd ? 'spare' : 'short'}>
                      <span>{stageEstimate.budgetUsd >= stageEstimate.estimatedTotalUsd ? 'To spare' : 'Short by'}</span>
                      <strong>{formatUsd(stageEstimate.budgetUsd < stageEstimate.estimatedTotalUsd
                        ? Math.ceil(stageEstimate.estimatedTotalUsd - stageEstimate.budgetUsd)
                        : Math.floor(stageEstimate.budgetUsd - stageEstimate.estimatedTotalUsd))}</strong>
                    </article>}
                  </div>
                </div>

                <div className="guidance">
                  {needsQuotes && <p><strong>Add from your quote</strong> · {stageEstimate.quotes.join(', ')}. Coverage excludes these costs.</p>}
                  {nextLockedStage ? <>
                    <strong>About {formatUsd(Math.ceil(gap))} more {needsQuotes ? 'for priced work through' : 'to finish'} {nextLockedStage.label}</strong>
                    <details className="savings">
                      <summary>Try extra savings</summary>
                      <label htmlFor="extra-savings">Extra savings beyond this budget (USD)</label>
                      <Input id="extra-savings" type="number" min="0" step="0.01" inputMode="decimal"
                        value={savings} placeholder="0" onChange={event => setSavings(event.target.value)} />
                      <p aria-live="polite">{remaining === null ? 'Enter zero or a positive amount.'
                        : remaining > 0 ? formatUsd(Math.ceil(remaining)) + ' still needed for ' + nextLockedStage.label
                          : 'These savings cover ' + (needsQuotes ? 'priced work through ' : '') + nextLockedStage.label + '.'}</p>
                      <small>For this page only. Your budget stays unchanged.</small>
                    </details>
                  </> : needsQuotes ? null : buildStageCount === 0 ? 'All remaining items are deferred. Select an item below to include it now.'
                    : <>{coverageLabel}{stageEstimate.budgetUsd > stageEstimate.estimatedTotalUsd ? <>, with about <strong>{formatUsd(Math.floor(stageEstimate.budgetUsd - stageEstimate.estimatedTotalUsd))}</strong> to spare</> : ''}.</>}
                </div>

                <section className="comparison" aria-label="Compare estimates">
                  {baseline ? <>
                    <div className="comparison-values">
                      <div>Kept estimate<strong>{formatUsd(baseline.total)}</strong></div>
                      <div>Current estimate<strong>{formatUsd(stageEstimate.estimatedTotalUsd)}</strong></div>
                    </div>
                    <p role="status">{difference === 0 ? 'Same rounded total' : formatUsd(Math.abs(difference)) + (difference > 0 ? ' more' : ' less')}</p>
                    {changedChoices.some(key => ['Labour', 'Stages', 'Extras'].includes(key)) &&
                      <strong>These estimates cover different work.</strong>}
                    {changedChoices.map(key => <p key={key}>{key} · {baseline.choices[key]} → {choices[key]}</p>)}
                    <Button variant="secondary" onClick={() => setBaseline(null)}>Clear comparison</Button>
                  </> : <>
                    <Button variant="secondary" onClick={() => setBaseline({ total: stageEstimate.estimatedTotalUsd, choices })}>
                      Keep this estimate
                    </Button>
                    <p>Compare totals as you change options. Resets on reload.</p>
                  </>}
                </section>

                <StageReachList rows={stageEstimate.rows} reachableStageId={stageEstimate.reachableStageId} lines={currentMaterials} onStatusChange={setStatus} />

                <section className="panel-card add-later" aria-labelledby="add-later-heading">
                  <div className="section-head"><h2 id="add-later-heading">ADD LATER</h2></div>
                  <p className="add-later-intro">
                    Often added after moving in. Tick any you want counted now.
                    {includeLabor && ' Prices include their labour.'}
                  </p>
                  <div className="add-later-items">
                    {stageEstimate.addLater.map(({ id, label, why, usd, quotes }) => (
                      <label key={id} className="add-later-row">
                        <span className="add-later-check">
                          <input
                            type="checkbox"
                            checked={addLater.includes(id)}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setAddLater((current) => checked ? [...current, id] : current.filter((item) => item !== id));
                            }}
                            aria-describedby={`add-later-${id}-why`}
                          />
                        </span>
                        <span className="add-later-copy">
                          <strong>{label}</strong>
                          <small id={`add-later-${id}-why`}>{why}</small>
                          {quotes.length > 0 && <small>Add from your quote · {quotes.join(', ')}</small>}
                        </span>
                        <strong className="add-later-price">{quotes.length && !usd ? '—' : formatUsd(usd)}</strong>
                      </label>
                    ))}
                  </div>
                  <p className="add-later-footer">
                    {stageEstimate.addLater.some((item) => !item.included)
                      ? `Add later: ${formatUsd(stageEstimate.addLaterUsd)}${deferredQuotes ? ' plus quotes' : ''}`
                      : 'Everything is counted.'}
                  </p>
                </section>

                <div className="budget-split">
                  <h3>Where the money goes</h3>
                  <CostDonut
                    size="sm"
                    format={formatUsd}
                    centerLabel="With fees"
                    hideEmpty
                    slices={[
                      { label: 'Materials', value: stageEstimate.materialsUsd, color: 'var(--color-settings-heading)' },
                      { label: 'Labour', value: stageEstimate.laborUsd, color: COST_COLORS.labor },
                      { label: 'Council fees & inspections', value: councilFees.low, color: COST_COLORS.fees, note: 'Low-density stand' },
                    ]}
                  />
                  {councilFees.low > 0 && (
                    <p className="council-note">
                      Council fees are from the {COUNCIL_TARIFF.name} for a low-density stand ({formatUsd(councilFees.high)} in high density) and are not counted in how far your budget goes. Drawings are extra.
                    </p>
                  )}
                </div>

                <p className="note">Indicative only: prices, design and your builder&apos;s rates will move the final figure.</p>

                <FindContractorCTA projectType="house" />


                {/* Save Project / Share / Generate BOQ, in this order, is the
                    action row every budget tab shows — the solar and borehole
                    explorers repeat it so switching tabs does not change what
                    the buttons at the bottom are or where they sit. */}
                {houseBOQ && (stageEstimate.addLaterUsd > 0 || deferredQuotes) && (
                  <p className="boq-scope">
                    <strong>Full BOQ{(needsQuotes || deferredQuotes) && ' priced subtotal'} · {formatExactUsd(houseBOQ.totals.usd)}</strong><br />
                    Saving or downloading includes deferred items ({formatUsd(stageEstimate.addLaterUsd)}{deferredQuotes && ' plus quotes'}).
                    Sharing keeps your current selections.
                  </p>
                )}
                <div className="actions">
                  <Button
                    variant="primary"
                    className="save-budget-action"
                    icon={<FloppyDisk size={16} />}
                    onClick={handleSaveProject}
                    loading={isSavingProject}
                  >
                    Save Project
                  </Button>
                  <Button variant="secondary" icon={<ShareNetwork size={16} />} onClick={handleShare}>
                    Share
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<FileText size={16} />}
                    onClick={handleGenerateBOQ}
                    loading={isGeneratingBOQ}
                  >
                    Generate BOQ
                  </Button>
                </div>
              </>
            ) : (
              <div className="empty">
                <h3>Start with budget + floor size</h3>
                <p>
                  Once valid values are entered, this panel will show stage-by-stage affordability and suggested next
                  spending targets.
                </p>
              </div>
            )}
          </div>
        </section>
        )}
      </div>

      <style jsx>{`
        .mobile-budget-headline { display: none; }
        #budget-results { scroll-margin-top: 100px; }
        @media (max-width: 767px) {
          .mobile-budget-headline {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 8px 12px;
            min-height: 72px;
            background: var(--studio-steel);
            color: var(--studio-ink);
            border-radius: 12px;
            font-size: 14px;
            font-variant-numeric: tabular-nums;
          }
          .mobile-budget-headline strong { font-size: 17px; color: var(--studio-ink); }
          .mobile-budget-headline p { margin: 0; color: var(--studio-muted); }
          .mobile-budget-headline a { display: flex; align-items: center; min-height: 44px; max-width: 78px; color: var(--studio-brass); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
        }
        @media (max-width: 767px) and (min-height: 600px) {
          .mobile-budget-headline { position: sticky; top: 52px; z-index: 2; }
          .control-panel :global(:focus-visible) { scroll-margin-top: 172px; }
        }
        .assumptions > summary { cursor: pointer; min-height: 44px; font-weight: 700; }
        .assumptions > summary span { display: block; margin-top: 4px; font-size: 14px; font-weight: 400; }
        .roof-choice { position: relative; }
        .selected-check { position: absolute; top: 4px; right: 4px; }

        /* Rendered outside this component, so it needs :global to be styled. */
        .explorer-panel :global(.explorer-loading) {
          min-height: 60vh;
          margin: 0;
          padding: 24px 16px;
          color: var(--color-text-secondary);
          font-size: 0.875rem;
        }

        .explorer-panel {
          position: relative;
          /* An auto margin in this flex column turns off stretching, so the
             width has to be set or the panel grows to fit its content. */
          width: 100%;
          min-width: 0;
          max-width: 920px;
          margin: 0 auto;
          padding: 0 0 48px;
        }
        .budget-checker-page {
          --color-text-muted: var(--color-detail);
          position: relative;
          max-width: 1260px;
          margin: 0 auto;
          padding: 20px 20px 84px;
          display: flex;
          flex-direction: column;
          gap: 18px;
          isolation: isolate;
        }

        .budget-modes {
          position: relative;
          z-index: 1;
          margin-bottom: 20px;
        }

        .budget-modes__grid {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        /* One row on a phone, swiped sideways, rather than three rows of tabs. */
        @media (max-width: 640px) {
          :global(.main-content.mobile-navy > .page-content:has(> .budget-checker-page)) {
            padding-inline: 4px;
          }

          :global(.main-content.mobile-navy > .page-content:has(> .budget-checker-page) > .page-title) {
            margin-inline: 12px;
          }

          .budget-modes__grid {
            flex-wrap: nowrap;
            overflow-x: auto;
            scrollbar-width: none;
            margin: 0 -12px;
            padding: 2px 12px;
          }
          .budget-modes__grid::-webkit-scrollbar {
            display: none;
          }
          .budget-mode-card {
            flex: 0 0 auto;
          }
        }

        /* A row of tabs: the description is on hover (title) — five large
           cards pushed the estimator itself below the fold. */
        .budget-mode-card {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          min-height: 44px;
          padding: 8px 16px;
          border-radius: 999px;
          border: 1px solid var(--color-border);
          background: var(--color-surface);
          font: inherit;
          cursor: pointer;
          transition: none;
        }
      @media (hover: hover) and (pointer: fine) {
          .budget-mode-card:hover {
              border-color: var(--color-disabled);
        }
      }

        .budget-mode-card.is-active {
          border-color: var(--color-gold-ink);
          background: var(--color-selected-surface);
        }

        .budget-mode-card :global(svg) {
          color: var(--color-link);
        }

        .budget-mode-card.is-active :global(svg) {
          color: var(--color-gold-ink);
        }

        .budget-mode-card strong {
          font-size: 0.875rem;
          font-weight: 700;
          color: var(--color-text);
        }

        .budget-mode-card:focus-visible {
          outline: 3px solid var(--color-accent);
          outline-offset: 2px;
        }

        .ring-col {
          display: grid;
          justify-items: center;
          gap: 8px;
        }

        .status-pill {
          border-radius: 999px;
          padding: 4px 10px;
          font-size: 0.75rem;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          font-weight: 700;
          max-width: 160px;
          text-align: center;
          color: var(--color-budget-selected-text);
          background: var(--color-active-wash);
        }

        .status-pill.tone-idle {
          color: var(--color-text-secondary);
          background: var(--color-surface-quiet);
        }

        .status-pill.tone-quotes {
          color: var(--color-admin-badge-ink);
          background: var(--color-budget-warning-wash);
        }

        .status-pill.tone-secure {
          color: var(--color-verified-ink);
          background: var(--color-verified-bg);
        }

        .status-pill.tone-fragile {
          color: var(--color-budget-shortfall);
          background: var(--color-danger-badge-bg);
        }

        .result-stats article.short strong {
          color: var(--color-danger-fg);
        }

        .result-stats article.spare strong {
          color: var(--color-success-fg);
        }

        .assumption {
          display: grid;
          gap: 6px;
          padding: 10px 0;
        }

        .assumption + .assumption {
          border-top: 1px solid var(--color-stage-divider);
        }

        .assumption-label {
          font-size: 0.75rem;
          font-weight: 700;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--color-text-muted);
        }

        .assumption small {
          font-size: 0.75rem;
          color: var(--color-text-muted);
        }

        .labour-row {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .labour-off {
          font-size: 0.85rem;
          color: var(--color-text-muted);
        }

        .link-button {
          justify-self: start;
          border: none;
          background: none;
          padding: 0;
          font: inherit;
          font-size: 0.78rem;
          font-weight: 600;
          color: var(--color-info-fg);
          text-decoration: underline;
          text-underline-offset: 2px;
          cursor: pointer;
        }

        .segmented {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .segmented button {
          min-height: 40px;
          padding: 6px 14px;
          border-radius: 10px;
          border: 1px solid var(--color-divider);
          background: var(--color-surface-raised);
          font: inherit;
          font-size: 0.84rem;
          font-weight: 600;
          color: var(--color-detail-strong);
          cursor: pointer;
        }

        .segmented button.on {
          border-color: var(--color-focus-ring);
          background: var(--color-selected-surface);
          color: var(--color-budget-selected-text);
          box-shadow: 0 0 0 1px var(--color-focus-ring);
        }

        .segmented button:focus-visible,
        .link-button:focus-visible {
          outline: 2px solid var(--color-focus-ring);
          outline-offset: 2px;
        }

        .workspace-grid {
          display: grid;
          grid-template-columns: minmax(0, 0.88fr) minmax(0, 1.12fr);
          gap: 14px;
          align-items: start;
        }

        .control-panel,
        .results-panel {
          border-radius: var(--card-radius);
          border: var(--card-border);
          background: var(--color-surface);
          padding: 14px;
          box-shadow: var(--card-shadow);
        }

        .control-panel {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .panel-card {
          border-radius: 14px;
          border: 1px solid color-mix(in srgb, var(--color-disabled) 22%, transparent);
          background: color-mix(in srgb, var(--color-surface-subtle) 86%, transparent);
          padding: 12px;
        }

        .add-later { margin: 12px 0; }
        .add-later-intro, .add-later-copy small, .add-later-total {
          font-size: 0.75rem;
          line-height: 1.5;
          color: var(--color-text-muted);
        }
        .add-later-intro { margin: 0 0 8px; }
        .add-later-row {
          display: grid;
          grid-template-columns: 40px minmax(0, 1fr) auto;
          align-items: center;
          gap: 8px;
          padding: 10px 0;
          cursor: pointer;
        }
        .add-later-row + .add-later-row { border-top: 1px solid var(--color-divider); }
        .add-later-check { display: grid; place-items: center; min-height: 44px; }
        .add-later-check input { width: 20px; height: 20px; margin: 0; accent-color: var(--color-focus-ring); cursor: pointer; }
        .add-later-check input:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 3px; }
        .add-later-copy { display: grid; gap: 3px; min-width: 0; }
        .add-later-copy strong, .add-later-price { font-size: 0.84rem; color: var(--color-heading); }
        .add-later-price, .result-stats strong { white-space: nowrap; font-variant-numeric: tabular-nums; }
        .add-later-total { display: block; margin-top: 5px; }
        .add-later-footer { margin: 0; padding-top: 10px; border-top: 1px solid var(--color-divider); font-size: 0.8rem; font-weight: 600; }

        .section-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          margin-bottom: 10px;
        }

        .section-head h2 {
          margin: 0;
          font-size: 0.88rem;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          font-weight: 800;
          color: var(--color-heading);
        }

        .section-head span {
          font-size: 0.75rem;
          color: var(--color-text-muted);
          text-transform: uppercase;
          letter-spacing: 0.07em;
          font-weight: 700;
        }

        .field + .field {
          margin-top: 10px;
        }

        .field label {
          display: block;
          margin-bottom: 6px;
          font-size: 0.75rem;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          font-weight: 700;
          color: var(--color-text-muted);
        }

        .presets {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          margin: 10px 0 0;
        }

        .preset {
          min-height: 44px;
          border: 1px solid color-mix(in srgb, var(--color-disabled) 40%, transparent);
          border-radius: 999px;
          background: var(--color-surface-raised);
          padding: 6px 10px;
          font-size: 0.75rem;
          font-weight: 700;
          color: var(--color-heading);
          cursor: pointer;
          transition: none;
        }
      @media (hover: hover) and (pointer: fine) {
          .preset:hover {
              border-color: color-mix(in srgb, var(--color-focus-ring) 56%, transparent);
              box-shadow: 0 6px 14px color-mix(in srgb, var(--color-budget-focus-glow) 20%, transparent);
        }
      }

        .preset.active {
          border-color: color-mix(in srgb, var(--color-focus-ring) 66%, transparent);
          background: color-mix(in srgb, var(--color-active-wash) 74%, transparent);
        }

        .result-top {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          gap: 14px;
          align-items: center;
          margin-bottom: 12px;
        }

        @media (min-width: 1121px) and (min-height: 740px) {
          .result-top {
            position: sticky;
            top: 65px;
            z-index: 2;
            padding-block: 8px;
            background: var(--color-surface);
            border-bottom: 1px solid var(--color-border);
          }

          .results-panel :global(:focus-visible) { scroll-margin-top: 260px; }
        }

        .coverage-ring {
          width: 130px;
          height: 130px;
          border-radius: 50%;
          padding: 11px;
          box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-disabled) 20%, transparent);
          animation: none;
        }

        .coverage-ring > div {
          width: 100%;
          height: 100%;
          border-radius: 50%;
          background: var(--color-surface-subtle);
          border: 1px solid color-mix(in srgb, var(--color-disabled) 22%, transparent);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 2px;
        }

        .coverage-ring span {
          font-size: 0.75rem;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: var(--color-text-muted);
          font-weight: 700;
        }

        .coverage-ring strong {
          font-size: 1.28rem;
          color: var(--color-heading);
        }

        .result-stats {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }

        .result-stats article {
          border-radius: 12px;
          border: 1px solid color-mix(in srgb, var(--color-disabled) 24%, transparent);
          background: color-mix(in srgb, var(--color-surface-subtle) 94%, transparent);
          padding: 10px;
        }

        .result-stats span {
          display: block;
          font-size: 0.75rem;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: var(--color-text-muted);
          font-weight: 700;
          margin-bottom: 5px;
        }

        .result-stats .move-in-total {
          background: var(--studio-steel);
          border-color: var(--studio-line);
        }

        .result-stats .move-in-total strong, .move-in-total .add-later-total { color: var(--studio-ink); }
        .move-in-total > span {
          display: flex;
          align-items: center;
          gap: 5px;
          color: var(--studio-brass);
        }

        .move-in-total > span :global(svg) {
          flex: none;
        }

        .result-stats strong, .add-later-price { font-family: var(--font-mono); }

        .result-stats strong {
          font-size: 0.93rem;
          color: var(--color-heading);
          line-height: 1.3;
        }

        .roof-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
          gap: 8px;
        }
        .roof-shapes {
          grid-template-columns: repeat(3, minmax(0, 1fr));
          margin-bottom: 10px;
        }
        .roof-choice {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
          min-height: 44px;
          border: 1px solid var(--color-divider);
          border-radius: 12px;
          padding: 10px 8px;
          background: var(--color-surface-raised);
          color: var(--color-detail-strong);
          font-size: 0.78rem;
          font-weight: 600;
          text-align: center;
          line-height: 1.25;
          cursor: pointer;
        }
        .roof-choice.selected {
          border-color: var(--color-focus-ring);
          background: var(--color-selected-surface);
          color: var(--color-budget-selected-text);
          box-shadow: 0 0 0 1px var(--color-focus-ring);
        }
        .roof-choice :global(.roof-icon) {
          width: 48px;
          height: 24px;
        }
        .roof-sub {
          margin: 10px 0 6px;
          font-size: 0.75rem;
          font-weight: 700;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--color-text-muted);
        }
        .roof-sub:first-of-type {
          margin-top: 0;
        }
        .labour-explain {
          margin-top: 8px;
          border: 1px solid var(--color-divider);
          border-radius: 10px;
          padding: 8px 12px;
          background: var(--color-surface-subtle);
          font-size: 0.78rem;
          line-height: 1.5;
          color: var(--color-detail);
        }
        .labour-explain summary {
          cursor: pointer;
          font-weight: 700;
          color: var(--color-budget-selected-text);
        }
        .labour-explain p {
          margin: 6px 0;
        }
        .labour-explain table {
          width: 100%;
          border-collapse: collapse;
          margin: 6px 0;
        }
        .labour-explain th,
        .labour-explain td {
          padding: 3px 4px;
          text-align: right;
          border-bottom: 1px solid var(--color-divider);
          font-weight: 500;
        }
        .labour-explain th[scope='row'],
        .labour-explain thead th:first-child {
          text-align: left;
        }
        .labour-explain thead th {
          font-weight: 700;
          color: var(--color-detail-strong);
        }
        .labour-note {
          margin: 6px 0 0;
          font-size: 0.75rem;
          line-height: 1.4;
          color: var(--color-text-muted);
        }
        .budget-split {
          border: 1px solid var(--color-divider);
          border-radius: 14px;
          padding: 14px;
          margin-bottom: 12px;
        }
        .budget-split h3 {
          margin: 0 0 12px;
          font-size: 0.95rem;
          font-weight: 700;
          color: var(--color-text);
        }
        .council-note {
          margin: 12px 0 0;
          font-size: 0.8rem;
          line-height: 1.5;
          color: var(--color-detail);
        }
        .boq-scope { margin: 12px 0; font-size: 14px; line-height: 1.5; }
        .boq-scope strong { font-variant-numeric: tabular-nums; }
        .comparison { padding: 4px 0 16px; font-size: 14px; overflow-wrap: anywhere; }
        .comparison-values { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .comparison-values strong { display: block; font-size: 20px; font-variant-numeric: tabular-nums; }
        .comparison p, .savings p { margin: 6px 0; }
        .comparison p[role="status"] { font-weight: 700; }
        .savings summary { cursor: pointer; line-height: 44px; text-decoration: underline; }
        .savings label { display: block; margin-bottom: 6px; }
        .guidance {
          border-radius: 12px;
          padding: 11px 14px;
          font-size: 0.86rem;
          line-height: 1.5;
          color: var(--color-budget-selected-text);
          background: var(--color-info-bg);
          margin-bottom: 12px;
        }

        .guidance :global(strong) {
          font-weight: 800;
        }

        .note {
          margin: 10px 0 0;
          font-size: 0.75rem;
          color: var(--color-text-muted);
          line-height: 1.5;
        }

        .actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 11px;
          padding-top: 10px;
          border-top: 1px solid color-mix(in srgb, var(--color-disabled) 22%, transparent);
        }

        .empty {
          min-height: 280px;
          border-radius: 14px;
          border: 1px dashed color-mix(in srgb, var(--color-disabled) 36%, transparent);
          background: linear-gradient(140deg, color-mix(in srgb, var(--color-surface-subtle) 93%, transparent), color-mix(in srgb, var(--color-info-bg) 90%, transparent));
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          gap: 8px;
          padding: 24px;
        }

        .empty h3 {
          margin: 0;
          font-size: 1.06rem;
          color: var(--color-heading);
        }

        .empty p {
          margin: 0;
          font-size: 0.86rem;
          line-height: 1.6;
          color: var(--color-text-muted);
          max-width: 430px;
        }

        @media (max-width: 1120px) {
          .workspace-grid {
            grid-template-columns: 1fr;
          }

          .result-stats {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }

        @media (max-width: 840px) {
          .result-top {
            grid-template-columns: 1fr;
            justify-items: center;
          }

          .result-stats {
            width: 100%;
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 640px) {
          .budget-mode-card:focus-visible {
            outline-color: var(--color-gold-on-navy);
          }

          .budget-checker-page {
            padding: 14px 12px 74px;
          }


          .control-panel,
          .results-panel {
            padding: 8px;
          }

          .actions {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .actions :global(.save-budget-action) {
            grid-column: 1 / -1;
          }

          .actions :global(.btn) {
            width: 100%;
            min-height: 44px;
          }

          .actions :global(.btn-secondary) {
            padding-inline: 8px;
          }
        }

      `}</style>
    </MainLayout>
  );
}
