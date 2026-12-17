'use client';

import { isLaborCategory } from '@/lib/calculations/laborSubstages';
import { estimateRateDetails, type pricedPlanAreas } from '@/lib/calculations';
import { formatQuantity } from '@/lib/format';
import { groupBoqByStage } from '@/lib/boqPresentation';
import { Fragment, useState, useMemo, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/shadcn/dialog';
import { Drawer, DrawerContent, DrawerTitle, DrawerDescription, DrawerScrollArea } from '@/components/shadcn/drawer';
import { useOverlayFocus } from '@/components/ui/useOverlayFocus';
import Card from '@/components/ui/Card';
import SavingOverlay from '@/components/ui/SavingOverlay';
import { useCurrency } from '@/components/ui/CurrencyToggle';
import { useAuth } from '@/components/providers/AuthProvider';
import { createProject, saveProjectWithItems } from '@/lib/services/projects';
import { setCreatedProjectSnapshot, setOptimisticProjectCard } from '@/lib/projectCreationCache';
import {
  ArrowLeft,
  DownloadSimple,
  WhatsappLogo,
  FloppyDisk,
  ArrowsClockwise,
  Trash,
  PencilSimple,
  Check,
  X,
  CaretDown,
  CaretRight,
  CircleNotch,
} from '@phosphor-icons/react';
import { GeneratedBOQItem, ProjectInfo, VisionConfig, DetectedRoom, normalizeConfigToArrays, planMaterialSummary } from '@/lib/vision/types';
import ReviewWorkspace from '@/components/boq/ReviewWorkspace';
import type { BoqReview } from '@/store/boqWizardStore';
import { loadPdfExport, PDF_LOAD_ERROR } from '@/lib/loadPdfExport';
import { newVisionSave, visionAuthUrl, writeVisionSave, type PendingVisionSave } from '@/lib/vision/pendingSave';

interface BOQResultsStepProps {
  review: BoqReview;
  items: GeneratedBOQItem[];
  totals: { usd: number; zwg: number };
  projectInfo: ProjectInfo;
  areas: ReturnType<typeof pricedPlanAreas>;
  config: VisionConfig;
  /** Not displayed here — carried only so a sign-in redirect can restore it. */
  editedRooms: DetectedRoom[];
  onItemUpdate: (itemId: string, updates: Partial<GeneratedBOQItem>) => void;
  onItemRemove: (itemId: string) => void;
  onBack: () => void;
  onStartOver: () => void;
  /** True when this render is a resume after signing in — fires Save once, automatically. */
  autoSave: boolean;
  pending: PendingVisionSave | null;
  onSaveFailure: (draft: PendingVisionSave) => void;
}

const fieldLabels = {
  materialName: 'Material name',
  quantity: 'Quantity',
  unit: 'Unit',
  unitPriceUsd: 'Unit price',
};

type EditField = keyof typeof fieldLabels;

// A unit rate can include fractions of a cent even when it exceeds a dollar.
const unitRate = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4,
});

interface EditingState {
  itemId: string | null;
  field: EditField | null;
  value: string;
}

const ENABLEMENT_ITEM_TAG = '[Enablement Cost]';

const LOCATION_TYPE_LABELS: Record<string, string> = {
  urban: 'Urban',
  'peri-urban': 'Peri-Urban',
  rural: 'Rural',
};

const SOIL_LABELS: Record<string, string> = {
  sandy: 'Sandy',
  clay_black_mountain: 'Clay / Black Mountain',
  loam: 'Loam',
  rock: 'Rock',
};

const SLOPE_LABELS: Record<string, string> = {
  flat: 'Flat',
  gentle: 'Gentle Slope',
  moderate: 'Moderate Slope',
  steep: 'Steep',
};

const stripEnablementTag = (note: string) =>
  note.startsWith(ENABLEMENT_ITEM_TAG)
    ? note.replace(ENABLEMENT_ITEM_TAG, '').trim()
    : note;

const buildLocationLabel = (projectInfo: ProjectInfo) => {
  const parts = [
    projectInfo.locationType ? LOCATION_TYPE_LABELS[projectInfo.locationType] || projectInfo.locationType : '',
    projectInfo.location || '',
  ].filter(Boolean);

  return parts.join(' - ');
};

export function planScopeForSave(config: VisionConfig): Pick<Parameters<typeof createProject>[0], 'scope' | 'selected_stages'> {
  const { scopes } = normalizeConfigToArrays(config);
  const stages = scopes.filter((scope) => scope !== 'full_house');
  if (scopes.includes('full_house') || stages.length === 0) {
    return { scope: 'entire_house', selected_stages: null };
  }
  // The projects.scope enum has no Services value. selected_stages carries it.
  return {
    scope: stages.length === 1 && stages[0] !== 'services' ? stages[0] : 'entire_house',
    selected_stages: stages,
  };
}

export default function BOQResultsStep({
  review,
  items,
  totals,
  projectInfo,
  areas,
  config,
  editedRooms,
  onItemUpdate,
  onItemRemove,
  onBack,
  onStartOver,
  autoSave,
  pending,
  onSaveFailure,
}: BOQResultsStepProps) {
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  const saving = useRef(false);
  const { formatPrice } = useCurrency();
  const grossArea = formatQuantity(areas.gross, 'm²');
  const areaDetails = [
    `Rooms ${formatQuantity(areas.rooms, 'm²')}`,
    `Ground floor ${formatQuantity(areas.ground, 'm²')}`,
    ...(areas.upper > 0 ? [`Upper floor ${formatQuantity(areas.upper, 'm²')}`] : []),
  ].join(' · ');
  const totalUsd = formatPrice(totals.usd);
  const materialSummary = planMaterialSummary(config);
  const { geotechDocument } = review;
  const editor = useRef<HTMLDivElement>(null);
  const [editingState, setEditingState] = useState<EditingState>({ itemId: null, field: null, value: '' });
  // isEdited also covers quantity, name and unit changes. Track only rate edits here.
  const [editedRates, setEditedRates] = useState<Set<string>>(() => new Set());
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [showSavePrompt, setShowSavePrompt] = useState(false);
  const [phonePrompt, setPhonePrompt] = useState(false);
  const promptFocus = useOverlayFocus();
  const Prompt = phonePrompt ? Drawer : Dialog;
  const PromptContent = phonePrompt ? DrawerContent : DialogContent;
  const PromptTitle = phonePrompt ? DrawerTitle : DialogTitle;
  const PromptDescription = phonePrompt ? DrawerDescription : DialogDescription;
  const PromptBody = phonePrompt ? DrawerScrollArea : 'div';
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveMessage, setSaveMessage] = useState('Creating your project...');
  const [saveSteps, setSaveSteps] = useState<Array<{ label: string; status: 'pending' | 'active' | 'done' }>>([]);
  const locationLabel = useMemo(() => buildLocationLabel(projectInfo), [projectInfo]);
  const profileLabel = useMemo(() => {
    const parts = [
      projectInfo.soilType ? SOIL_LABELS[projectInfo.soilType] || projectInfo.soilType : '',
      projectInfo.siteSlope ? SLOPE_LABELS[projectInfo.siteSlope] || projectInfo.siteSlope : '',
    ].filter(Boolean);
    return parts.join(' | ');
  }, [projectInfo.siteSlope, projectInfo.soilType]);

  // Group items by category
  const groupedItems = useMemo(() => groupBoqByStage(items), [items]);
  const laborTotals = useMemo(() => items.filter((item) => isLaborCategory(item.category)).reduce(
    (sum, item) => ({ usd: sum.usd + item.totalUsd, zwg: sum.zwg + item.totalZwg }),
    { usd: 0, zwg: 0 },
  ), [items]);
  const includesBoundaryWall = items.some((item) => item.materialId === 'durawall-panel');

  const categories = Object.keys(groupedItems);

  // Expand all categories by default
  useState(() => {
    setExpandedCategories(new Set(categories));
  });

  const toggleCategory = (category: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  };

  const startEditing = (
    itemId: string,
    field: EditField,
    currentValue: string | number,
  ) => {
    setEditingState({ itemId, field, value: currentValue.toString() });
  };

  const cancelEditing = () => {
    const cell = editor.current?.closest('td');
    setEditingState({ itemId: null, field: null, value: '' });
    // The edit button remounts when the input closes.
    requestAnimationFrame(() => cell?.querySelector<HTMLButtonElement>('.editable')?.focus());
  };

  const saveEditing = () => {
    if (!editingState.itemId || !editingState.field) return;

    if (editingState.field === 'materialName' || editingState.field === 'unit') {
      const value = editingState.value.trim();
      if (value) onItemUpdate(editingState.itemId, { [editingState.field]: value });
      cancelEditing();
      return;
    }

    const numValue = parseFloat(editingState.value);
    if (isNaN(numValue) || numValue < 0) {
      cancelEditing();
      return;
    }

    if (editingState.field === 'quantity') {
      onItemUpdate(editingState.itemId, { quantity: numValue });
    } else if (editingState.field === 'unitPriceUsd') {
      const id = editingState.itemId;
      setEditedRates((previous) => new Set(previous).add(id));
      // Update both USD and ZWG (using 30:1 rate)
      onItemUpdate(editingState.itemId, {
        unitPriceUsd: numValue,
        unitPriceZwg: numValue * 30,
      });
    }

    cancelEditing();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      saveEditing();
    }
    if (e.key === 'Escape') cancelEditing();
  };

  const handleExportPDF = async () => {
    const boqData = {
      projectName: projectInfo.name || 'Vision Takeoff Project',
      location: locationLabel,
      totalArea: areas.gross,
      areaDetails,
      items: items.map((item) => ({
        material_name: item.materialName,
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        unit_price_usd: item.unitPriceUsd,
        unit_price_zwg: item.unitPriceZwg,
        note: item.calculationNote,
      })),
      totals,
      config,
    };

    const pdf = await loadPdfExport('vision_takeoff');
    if (!pdf) {
      alert(PDF_LOAD_ERROR);
      return;
    }
    pdf.exportBOQToPDF(boqData);
  };

  const handleWhatsAppShare = () => {
    const summary = `*${projectInfo.name || 'Vision Takeoff BOQ'}*\n` +
      `Location: ${locationLabel || 'Not specified'}\n` +
      `${profileLabel ? `Site Profile: ${profileLabel}\n` : ''}` +
      `Gross floor area ${grossArea}\n${areaDetails}\n\n` +
      `*Total estimate (USD)* ${totalUsd}\n\n` +
      `Generated with ZimEstimate`;

    const encodedText = encodeURIComponent(summary);
    window.open(`https://wa.me/?text=${encodedText}`, '_blank');
  };

  const results = { projectInfo, config, editedRooms, generatedBOQ: items };
  const handleSave = async (event?: React.MouseEvent<HTMLButtonElement>) => {
    if (saving.current) return;
    if (user) {
      saving.current = true;
      let recoveryFailed = false;
      setIsSaving(true);
      setSaveError(null);
      setSaveMessage(pending?.projectId ? 'Saving materials...' : 'Creating your project...');
      setSaveSteps([
        { label: 'Creating project', status: 'active' },
        { label: 'Saving materials', status: 'pending' },
        { label: 'Finalizing', status: 'pending' },
      ]);

      try {
        const draft = pending ? { ...pending, results } : newVisionSave(results, user.id);
        const details = {
          name: projectInfo.name || 'Vision Takeoff Project',
          location: locationLabel,
          ...planScopeForSave(config),
          labor_preference: config.includeLabor ? 'with_labor' : 'materials_only',
          soil_type: projectInfo.soilType || null,
          site_slope: projectInfo.siteSlope || null,
        } satisfies Parameters<typeof createProject>[0];

        const createDraft = async () => {
          const { project, error } = await createProject({
            ...details,
            geotech_report_uploaded: Boolean(geotechDocument?.id),
            geotech_report_uploaded_at: geotechDocument?.createdAt || null,
            geotech_report_document_id: geotechDocument?.id || null,
            geotech_analysis_mode: geotechDocument?.id ? 'pro_available' : 'manual',
          });
          if (error || !project) throw error || new Error('Failed to create project');
          return project;
        };

        const saveItems = async (projectId: string) => {
          setSaveMessage('Saving materials...');
          setSaveSteps(prev => prev.map((step, index) => {
            if (index === 0) return { ...step, status: 'done' };
            if (index === 1) return { ...step, status: 'active' };
            return step;
          }));

          const boqItems = items.map((item, index) => ({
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

          // The user may have changed configuration between attempts.
          const { project, items: savedItems, error } = await saveProjectWithItems(
            projectId,
            { ...(draft.projectId ? details : {}), status: 'active' },
            boqItems,
          );
          if (error || !project) throw error || new Error('Could not confirm the project was saved.');
          return { savedProject: project, savedItems };
        };

        const { savedProject, savedItems } = await writeVisionSave(
          draft, user.id, createDraft, saveItems,
          (failed, stored) => {
            onSaveFailure(failed);
            recoveryFailed = !stored;
            if (stored && window.location.pathname === '/ai/vision-takeoff' && window.location.search !== `?resume=${failed.id}`) {
              window.history.replaceState(null, '', `?resume=${failed.id}`);
            }
          },
        );

        setSaveSteps(prev => prev.map((step, index) => {
          if (index <= 1) return { ...step, status: 'done' };
          if (index === 2) return { ...step, status: 'active' };
          return step;
        }));

        // Show success state briefly
        setSaveSuccess(true);
        setSaveMessage('Project saved!');
        setSaveSteps(prev => prev.map(step => ({ ...step, status: 'done' })));

        // Wait a moment to show success, then redirect
        await new Promise(resolve => setTimeout(resolve, 1000));

        setOptimisticProjectCard({
          id: savedProject.id,
          name: projectInfo.name || 'Vision Takeoff Project',
          location: locationLabel || '',
          type: 'vision',
        });
        setCreatedProjectSnapshot({
          project: savedProject,
          items: savedItems || [],
        });

        // Redirect to projects page
        const destination = `/projects?saved=${encodeURIComponent(savedProject.id)}&refresh=1`;
        if (pending) router.replace(destination);
        else router.push(destination);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to save project.';
        setSaveError(recoveryFailed
          ? `${message} Browser storage is unavailable. Keep this page open and retry here or download your PDF.`
          : message);
        saving.current = false;
        setIsSaving(false);
      }
    } else {
      // A tap doesn't focus buttons in every browser. Remember the actual
      // opener (header or Project documents) before the portal takes focus.
      event?.currentTarget.focus({ preventScroll: true });
      setPhonePrompt(window.matchMedia('(max-width: 768px)').matches);
      setShowSavePrompt(true);
    }
  };

  const autoSavedRef = useRef(false);
  useEffect(() => {
    if (!autoSave || autoSavedRef.current || !user || user.id !== pending?.ownerId) return;
    autoSavedRef.current = true;
    void handleSave();
    // Only the initial restored results should trigger a write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, user, pending]);

  const persistAndRedirect = (route: '/auth/login' | '/auth/signup') => {
    const draft = pending ? { ...pending, results } : newVisionSave(results);
    const url = visionAuthUrl(route, draft);
    if (url) {
      window.location.href = url;
      return;
    }
    setShowSavePrompt(false);
    setSaveError('We couldn’t keep your estimate for sign-in. Keep this page open, enable browser storage and try again, or download your PDF.');
  };

  return (
    <div className="boq-results">
      <div className="results-header">
        <div className="header-content">
          <h1>{projectInfo.name || 'Vision Takeoff Results'}</h1>
          {locationLabel && <p className="location">{locationLabel}</p>}
          {profileLabel && <p className="profile">{profileLabel}</p>}
          <p className="meta"><strong>Gross floor area {grossArea} · {totalUsd}</strong></p>
          <p className="meta">{areaDetails}</p>
        </div>

        <div className="header-actions">
          <button className="btn btn-icon" onClick={handleExportPDF} title="Download PDF">
            <DownloadSimple size={20} weight="light" />
          </button>
          <button className="btn btn-icon" onClick={handleWhatsAppShare} title="Share via WhatsApp">
            <WhatsappLogo size={20} weight="light" />
          </button>
          <button className="btn btn-primary" onClick={handleSave} disabled={isSaving}>
            {isSaving ? (
              <CircleNotch size={18} className="spinning" />
            ) : (
              <FloppyDisk size={18} weight="light" />
            )}
            {isAuthenticated ? 'Save & View Projects' : 'Save Project'}
          </button>
        </div>
      </div>

      {/* Error Display */}
      {saveError ? (
        <div className="save-error" role="alert">{saveError}</div>
      ) : pending && !autoSave && !isSaving && (
        <p role="status">{pending.ownerId
          ? 'Your estimate is restored. Choose Save to retry.'
          : 'Allow browser storage and choose Save to retry. Keep this page open or download your PDF.'}</p>
      )}

      <ReviewWorkspace
        planReview={{ ...review, locationType: projectInfo.locationType }}
        onSave={handleSave}
        isSaving={isSaving}
        sourceLabel="Generated from floor plan"
        title="Review your BOQ and pricing"
        description="Verify AI-derived quantities, edit prices or line items, and save when the estimate reflects the plan."
        primary={(
          <>
      {/* Totals Summary */}
      <Card className="totals-card">
        <div className="totals-grid">
          <div className="total-item">
            <span className="total-label">Materials</span>
            <span className="total-value">
              {formatPrice(totals.usd - laborTotals.usd, totals.zwg - laborTotals.zwg)}
            </span>
          </div>
          {config.includeLabor && (
            <div className="total-item">
              <span className="total-label">Labor</span>
              <span className="total-value">
                {formatPrice(laborTotals.usd, laborTotals.zwg)}
              </span>
            </div>
          )}
          <div className="total-item grand">
            <span className="total-label">Grand Total</span>
            <span className="total-value">{totalUsd}</span>
          </div>
        </div>
        {materialSummary.length > 0 && (
          <dl className="material-summary">
            {materialSummary.map(({ label, value }) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        )}
        {includesBoundaryWall && (
          <p className="estimate-assumption">The boundary wall assumes a 600 m² stand because the uploaded plan does not provide plot dimensions. Review or remove those lines if they do not apply.</p>
        )}
      </Card>

      {/* BOQ Table */}
      <Card className="boq-table-card">
        <div className="table-container">
          {categories.map((category) => (
            <div key={category} className="category-section">
              <button
                className="category-header"
                onClick={() => toggleCategory(category)}
              >
                {expandedCategories.has(category) ? (
                  <CaretDown size={18} weight="bold" />
                ) : (
                  <CaretRight size={18} weight="bold" />
                )}
                <span className="category-name">{category === 'labor' ? 'Other labour' : category.replace(/_/g, ' ')}</span>{/* Legacy section. */}
                <span className="category-count">{groupedItems[category].length} items · {formatPrice(groupedItems[category].reduce((sum, item) => sum + item.totalUsd, 0), groupedItems[category].reduce((sum, item) => sum + item.totalZwg, 0))}</span>
              </button>

              {expandedCategories.has(category) && (
                <table className="boq-table">
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th className="col-qty">Qty</th>
                      <th className="col-unit">Unit</th>
                      <th className="col-price">Unit Price</th>
                      <th className="col-total">Total</th>
                      <th className="col-actions"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedItems[category].map((item, index) => {
                      const isEnablement = item.calculationNote.startsWith(ENABLEMENT_ITEM_TAG);
                      const rate = estimateRateDetails({
                        materialId: item.materialId,
                        unitPriceUsd: item.unitPriceUsd,
                        category: item.category,
                        note: item.calculationNote,
                        rateEdited: editedRates.has(item.id),
                      }, config.locationType || projectInfo.locationType);
                      const renderField = (field: EditField, display: string) => {
                        const label = fieldLabels[field];
                        const subject = `${label.toLowerCase()} for ${item.materialName}`;
                        if (editingState.itemId !== item.id || editingState.field !== field) {
                          return (
                            <button
                              type="button"
                              className={field === 'materialName' ? 'editable material-name' : 'editable'}
                              onClick={() => startEditing(item.id, field, item[field])}
                              aria-label={`Edit ${subject}`}
                            >
                              <span>{display}</span>
                              <PencilSimple size={14} className="edit-icon" aria-hidden="true" />
                            </button>
                          );
                        }

                        const numeric = field === 'quantity' || field === 'unitPriceUsd';
                        return (
                          <div
                            className={field === 'materialName' ? 'edit-cell wide' : 'edit-cell'}
                            ref={editor}
                            onKeyDown={handleKeyDown}
                            onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
                          >
                            <input
                              type={numeric ? 'number' : 'text'}
                              aria-label={`${label} for ${item.materialName}`}
                              inputMode={numeric ? 'decimal' : undefined}
                              min={numeric ? 0 : undefined}
                              step={numeric ? 'any' : undefined}
                              value={editingState.value}
                              onChange={(e) => setEditingState({ ...editingState, value: e.target.value })}
                              autoFocus
                            />
                            <button type="button" onClick={saveEditing} className="edit-action save" aria-label={`Save ${subject}`}>
                              <Check size={18} weight="bold" />
                            </button>
                            <button type="button" onClick={cancelEditing} className="edit-action cancel" aria-label={`Cancel ${label.toLowerCase()} edit for ${item.materialName}`}>
                              <X size={18} weight="bold" />
                            </button>
                          </div>
                        );
                      };
                      return (
                      <Fragment key={item.id}>
                      {isLaborCategory(item.category) && (index === 0 || !isLaborCategory(groupedItems[category][index - 1].category)) && <tr><th colSpan={6} scope="colgroup" className="text-left text-xs text-[var(--pw-ink-slate-500)]">Labour</th></tr>}
                      <tr className={`${item.isEdited ? 'edited' : ''} ${isEnablement ? 'enablement' : ''}`.trim()}>
                        <td className="col-material">
                          <div className="material-cell">
                            {renderField('materialName', item.materialName)}
                            {isEnablement && (
                              <span className="enablement-chip">Enablement Cost</span>
                            )}
                            {rate.note && (
                              <span className="calc-note">{stripEnablementTag(rate.note)}</span>
                            )}
                          </div>
                        </td>
                        <td className="col-qty" data-label="Quantity">
                          {renderField('quantity', item.quantity.toLocaleString())}
                        </td>
                        <td className="col-unit" data-label="Unit">
                          {renderField('unit', item.unit)}
                        </td>
                        <td className="col-price" data-label="Unit price">
                          <div className="price-cell">
                            {renderField('unitPriceUsd', unitRate.format(item.unitPriceUsd))}
                            <span className="price-basis">{rate.basis}</span>
                          </div>
                        </td>
                        <td className="col-total" data-label="Line total">
                          {formatPrice(item.totalUsd, item.totalZwg)}
                        </td>
                        <td className="col-actions">
                          <button
                            className="remove-btn"
                            onClick={() => onItemRemove(item.id)}
                            title={isEnablement ? 'Remove suggested enablement cost' : 'Remove item'}
                            aria-label={`Remove ${item.materialName}`}
                          >
                            <Trash size={16} weight="light" />
                          </button>
                        </td>
                      </tr>
                      </Fragment>
                    )})}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      </Card>

          </>
        )}
      />

      {/* Footer Actions */}
      <div className="footer-actions">
        <button className="btn btn-secondary" onClick={onBack} disabled={isSaving}>
          <ArrowLeft size={18} weight="bold" />
          Back to Configuration
        </button>

        <button className="btn btn-ghost" onClick={onStartOver} disabled={isSaving}>
          <ArrowsClockwise size={18} weight="light" />
          Start Over
        </button>
      </div>

      {/* Saving Overlay */}
      <SavingOverlay
        isVisible={isSaving}
        message={saveMessage}
        success={saveSuccess}
        steps={saveSteps}
      />

      <Prompt open={showSavePrompt} onOpenChange={setShowSavePrompt}>
        <PromptContent
          {...promptFocus}
          {...(!phonePrompt && { showCloseButton: false })}
          className={phonePrompt ? 'bg-[var(--color-sheet)]' : 'max-h-[90dvh] overflow-y-auto p-0'}
        >
          <PromptBody>
            <div className="save-prompt">
              <span className="icon-tile mx-auto grid size-12 place-items-center rounded-xl" aria-hidden="true">
                <FloppyDisk size={28} weight="duotone" />
              </span>
              <PromptTitle asChild><h2>Save to Your Projects</h2></PromptTitle>
              <PromptDescription asChild>
                <p>Sign in or create an account to save this BOQ and access it anytime from your dashboard.</p>
              </PromptDescription>
              <button type="button" className="btn sign-in" onClick={() => persistAndRedirect('/auth/login')}>
                Sign In
              </button>
              <button type="button" className="btn create-account" onClick={() => persistAndRedirect('/auth/signup')}>
                Create Account
              </button>
              <button type="button" className="btn" onClick={() => setShowSavePrompt(false)}>
                Cancel
              </button>
            </div>
          </PromptBody>
        </PromptContent>
      </Prompt>

      <style jsx>{`
        .boq-results {
          max-width: 1000px;
          margin: 0 auto;
        }

        .results-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: var(--spacing-lg);
          gap: var(--spacing-lg);
        }

        .header-content h1 {
          font-size: 1.5rem;
          font-weight: 600;
          color: var(--color-text);
          margin: 0 0 var(--spacing-xs) 0;
        }

        .location {
          font-size: 0.875rem;
          color: var(--color-text-secondary);
          margin: 0;
        }

        .meta {
          font-size: 0.875rem;
          font-variant-numeric: tabular-nums;
          color: var(--color-text-secondary);
          margin: var(--spacing-xs) 0 0;
        }

        .profile {
          font-size: 0.75rem;
          color: var(--color-text-secondary);
          margin: var(--spacing-xs) 0 0;
        }

        .header-actions {
          display: flex;
          flex-wrap: wrap;
          gap: var(--spacing-sm);
        }

        .btn {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: var(--spacing-sm);
          padding: var(--spacing-sm) var(--spacing-md);
          border-radius: var(--radius-md);
          font-size: 0.875rem;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
          border: none;
        }

        .btn-icon {
          padding: var(--spacing-sm);
          background: rgba(6, 20, 47, 0.02);
          border: 1px solid var(--color-border-light);
          color: var(--color-text-secondary);
        }

        .btn-icon:hover {
          border-color: var(--color-accent);
          color: var(--color-accent);
        }

        .btn-primary {
          background: var(--color-primary);
          color: var(--color-text-inverse);
        }

        .btn-primary:hover {
          background: var(--color-primary-dark);
        }

        .btn-secondary {
          background: rgba(6, 20, 47, 0.02);
          border: 1px solid var(--color-border-light);
          color: var(--color-text-secondary);
        }

        .btn-secondary:hover {
          border-color: var(--color-text-muted);
          color: var(--color-text);
        }

        .btn-ghost {
          background: transparent;
          color: var(--color-text-muted);
        }

        .btn-ghost:hover {
          color: var(--color-text);
          background: rgba(6, 20, 47, 0.04);
        }

        .totals-card {
          margin-bottom: var(--spacing-lg);
        }

        .totals-grid {
          display: flex;
          flex-wrap: wrap;
          gap: var(--spacing-xl);
          align-items: center;
        }

        .material-summary {
          margin: var(--spacing-md) 0 0;
          padding-top: var(--spacing-md);
          border-top: 1px solid var(--color-border-light);
          font-size: 0.875rem;
          display: grid;
          gap: var(--spacing-sm);
        }
        .material-summary div { display: flex; flex-wrap: wrap; gap: 2px 12px; }
        .material-summary dt { color: var(--color-text-secondary); }
        .material-summary dd { margin: 0; font-weight: 600; color: var(--color-text); }

        .estimate-assumption {
          margin: var(--spacing-md) 0 0;
          color: var(--color-text-muted);
          font-size: 0.8rem;
          line-height: 1.5;
        }

        .total-item {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .total-item.grand {
          margin-left: auto;
          padding-left: var(--spacing-xl);
          border-left: 1px solid var(--color-border-light);
        }

        .total-label {
          font-size: 0.75rem;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--color-text-muted);
        }

        .total-value {
          font-size: 1.125rem;
          font-weight: 600;
          color: var(--color-text);
        }

        .total-item.grand .total-value {
          font-size: 1.5rem;
          color: var(--color-accent);
        }

        .boq-table-card {
          margin-bottom: var(--spacing-lg);
        }

        .table-container {
          overflow-x: auto;
        }

        .category-section {
          border-bottom: 1px solid var(--color-border-light);
        }

        .category-section:last-child {
          border-bottom: none;
        }

        .category-header {
          width: 100%;
          display: flex;
          align-items: center;
          gap: var(--spacing-sm);
          padding: var(--spacing-md);
          background: rgba(6, 20, 47, 0.02);
          border: none;
          cursor: pointer;
          text-align: left;
        }

        .category-header:hover {
          background: var(--color-surface);
        }

        .category-name {
          font-size: 0.875rem;
          font-weight: 600;
          color: var(--color-text);
          flex: 1;
        }

        .category-count {
          font-size: 0.75rem;
          color: var(--color-text-muted);
        }

        .boq-table {
          width: 100%;
          border-collapse: collapse;
        }

        .boq-table th,
        .boq-table td {
          padding: var(--spacing-sm) var(--spacing-md);
          text-align: left;
          font-size: 0.875rem;
        }

        .boq-table th {
          font-weight: 500;
          color: var(--color-text-muted);
          font-size: 0.75rem;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          border-bottom: 1px solid var(--color-border-light);
        }

        .boq-table td {
          color: var(--color-text);
          border-bottom: 1px solid var(--color-border-light);
        }

        .boq-table tr:last-child td {
          border-bottom: none;
        }

        .boq-table tr.edited {
          background: rgba(78, 154, 247, 0.12);
        }

        .boq-table tr.enablement {
          background: rgba(125, 211, 252, 0.2);
        }

        .col-qty,
        .col-unit,
        .col-price,
        .col-total {
          text-align: right;
          white-space: nowrap;
        }

        .col-actions {
          width: 44px;
          text-align: center;
        }

        .material-cell {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .material-name {
          font-weight: 500;
        }

        .calc-note {
          font-size: 0.75rem;
          color: var(--color-text-muted);
        }

        .price-cell {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 2px;
        }

        .price-basis {
          white-space: normal;
          text-align: left;
          max-width: 24ch;
          font-size: 0.75rem;
          color: var(--color-text-muted);
        }

        .enablement-chip {
          display: inline-flex;
          align-items: center;
          width: fit-content;
          font-size: 0.75rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--pw-ink-0369a1);
          background: rgba(125, 211, 252, 0.3);
          padding: 2px 6px;
          border-radius: 999px;
          font-weight: 600;
        }

        .editable,
        .edit-action,
        .remove-btn,
        .edit-cell input,
        .btn {
          min-width: 44px;
          min-height: 44px;
        }

        .editable {
          display: inline-flex;
          align-items: center;
          gap: var(--spacing-xs);
          cursor: pointer;
          padding: 2px 4px;
          text-align: left;
          overflow-wrap: anywhere;
          border-radius: var(--radius-sm);
          color: inherit;
          background: transparent;
          border: 0;
          font: inherit;
        }

        .btn:focus-visible,
        .editable:focus-visible,
        .edit-cell input:focus-visible,
        .edit-action:focus-visible,
        .remove-btn:focus-visible {
          outline: 3px solid var(--color-focus-ring);
          outline-offset: 2px;
        }

        .editable :global(.edit-icon) {
          flex: none;
          color: var(--color-link);
        }

        @media (hover: hover) and (pointer: fine) {
          .editable:hover { background: var(--color-info-bg); }
          .editable:not(:hover):not(:focus-visible) :global(.edit-icon) { opacity: 0; }
          .remove-btn:hover {
            background: var(--color-error-bg);
            color: var(--color-danger-fg);
          }
        }

        .edit-cell {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .edit-cell input {
          width: 112px;
          padding: 4px 8px;
          border: 1px solid var(--color-link);
          border-radius: var(--radius-sm);
          font-size: 16px;
          text-align: right;
          background: var(--input-bg);
          color: var(--color-text);
        }

        .edit-cell.wide input {
          width: min(240px, 42vw);
          text-align: left;
        }

        .edit-action,
        .remove-btn {
          flex: none;
          border: none;
          border-radius: var(--radius-md);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .edit-action.save {
          background: var(--color-estimate-action);
          color: white;
        }

        .edit-action.cancel {
          background: var(--color-mist);
          color: var(--color-text);
        }

        .remove-btn {
          background: transparent;
          color: var(--color-text-muted);
        }

        .footer-actions {
          display: flex;
          justify-content: space-between;
        }

        .save-prompt {
          display: grid;
          gap: 8px;
          padding: 24px;
          text-align: center;
          color: var(--color-text);
        }

        .save-prompt h2 {
          font-size: 1.25rem;
          font-weight: 700;
        }

        .save-prompt p {
          color: var(--color-text-secondary);
          font-size: 0.9375rem;
          margin-bottom: 12px;
        }

        .save-prompt .btn {
          font-weight: 600;
        }

        .save-prompt .sign-in {
          color: white;
          background: var(--color-estimate-action);
        }

        .save-prompt .create-account {
          background: var(--color-sheet-card);
          border: 1px solid var(--color-border);
          color: var(--color-link-strong);
        }

        :global([data-slot="drawer-content"]) .save-prompt {
          padding-bottom: max(16px, env(safe-area-inset-bottom));
          color: var(--studio-ink);
        }

        :global([data-slot="drawer-content"]) .save-prompt p { color: var(--studio-muted); }
        :global([data-slot="drawer-content"]) .save-prompt .btn:focus-visible {
          outline: 3px solid var(--studio-brass);
          outline-offset: 2px;
        }

        .save-error {
          background: rgba(239, 68, 68, 0.1);
          color: var(--color-error);
          padding: var(--spacing-sm) var(--spacing-md);
          border-radius: var(--radius-md);
          margin-bottom: var(--spacing-lg);
          font-size: 0.875rem;
        }

        .spinning {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        .btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        @media (prefers-reduced-motion: reduce) {
          .btn { transition: none; }
          .spinning { animation: none; }
        }

        @media (max-width: 900px) {
          .boq-table button, .edit-cell, .edit-cell input, .btn {
            scroll-margin-bottom: calc(var(--mobile-nav-height) + 12px);
          }
        }

        @media (max-width: 768px) {
          .results-header {
            flex-direction: column;
          }

          .totals-grid {
            flex-direction: column;
            align-items: flex-start;
          }

          .total-item.grand {
            margin-left: 0;
            padding-left: 0;
            padding-top: var(--spacing-md);
            border-left: none;
            border-top: 1px solid var(--color-border-light);
            width: 100%;
          }

          .table-container { overflow: visible; }
          .category-section { padding-bottom: 10px; }
          .category-header { min-height: 52px; }
          .boq-table, .boq-table tbody { display: block; width: 100%; }
          .boq-table thead { display: none; }
          .boq-table tr {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            margin: 10px;
            overflow: hidden;
            border: 1px solid var(--color-border-light);
            border-left: 3px solid var(--color-accent);
            border-radius: 11px;
            background: var(--color-background);
            box-shadow: 0 2px 8px rgba(6, 20, 47, 0.04);
          }
          .boq-table tr.edited { border-left-color: var(--color-warning); }
          .boq-table tr.enablement { border-left-color: #0284c7; }
          .boq-table td {
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 4px;
            min-width: 0;
            overflow-wrap: anywhere;
            padding: 10px 12px;
            border-bottom: 1px solid var(--color-border-light);
            white-space: normal;
            text-align: left;
          }
          .boq-table td::before {
            content: attr(data-label);
            color: var(--color-text-muted);
            font-size: 0.75rem;
            font-weight: 700;
            letter-spacing: .06em;
            text-transform: uppercase;
          }
          .boq-table .col-material {
            grid-column: 1 / -1;
            background: rgba(6, 20, 47, 0.025);
          }
          .boq-table .col-material::before, .boq-table .col-actions::before { content: none; }
          .boq-table .col-price { grid-column: 1 / -1; }
          .boq-table .col-total {
            justify-content: center;
            color: var(--color-accent);
            font-weight: 700;
            font-size: 1rem;
            border-bottom: 0;
          }
          .boq-table .col-actions {
            width: auto;
            align-items: flex-end;
            justify-content: center;
            border-bottom: 0;
          }
          .boq-table td:has(.edit-cell) { grid-column: 1 / -1; }
          .editable { max-width: 100%; }
          .material-cell, .price-cell { width: 100%; }
          .boq-table .edit-cell {
            display: grid;
            width: 100%;
            grid-template-columns: minmax(0, 1fr) 44px 44px;
          }
          .boq-table .edit-cell input { width: 100%; }
          .boq-table .edit-cell.wide input { grid-column: 1 / -1; }
          .boq-table .edit-cell.wide .save { grid-column: 2; }
          .boq-table .price-basis { line-height: 1.35; }

          .footer-actions {
            flex-direction: column;
            gap: var(--spacing-sm);
          }
        }
      `}</style>
    </div>
  );
}
