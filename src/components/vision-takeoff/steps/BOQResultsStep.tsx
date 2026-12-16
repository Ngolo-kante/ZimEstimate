'use client';

import { isLaborCategory } from '@/lib/calculations/laborSubstages';
import { estimateRateDetails, type pricedPlanAreas } from '@/lib/calculations';
import { formatQuantity } from '@/lib/format';
import { groupBoqByStage } from '@/lib/boqPresentation';
import { Fragment, useState, useMemo, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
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
import { GeneratedBOQItem, ProjectInfo, VisionConfig, DetectedRoom, normalizeConfigToArrays } from '@/lib/vision/types';
import ReviewWorkspace from '@/components/boq/ReviewWorkspace';
import { useBoqWizardStore } from '@/store/boqWizardStore';
import { loadPdfExport, PDF_LOAD_ERROR } from '@/lib/loadPdfExport';
import { newVisionSave, visionAuthUrl, writeVisionSave, type PendingVisionSave } from '@/lib/vision/pendingSave';

interface BOQResultsStepProps {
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

interface EditingState {
  itemId: string | null;
  field: 'materialName' | 'quantity' | 'unit' | 'unitPriceUsd' | null;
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

export default function BOQResultsStep({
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
  const geotechDocument = useBoqWizardStore((state) => state.geotechDocument);
  const updateProjectDetails = useBoqWizardStore((state) => state.updateProjectDetails);
  const [editingState, setEditingState] = useState<EditingState>({ itemId: null, field: null, value: '' });
  // isEdited also covers quantity, name and unit changes. Track only rate edits here.
  const [editedRates, setEditedRates] = useState<Set<string>>(() => new Set());
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [showSavePrompt, setShowSavePrompt] = useState(false);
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

  useEffect(() => {
    try {
      updateProjectDetails({
        name: projectInfo.name,
        locationType: projectInfo.locationType,
        locationCity: projectInfo.location,
        soilType: projectInfo.soilType === 'not_sure' ? '' : projectInfo.soilType,
        siteSlope: projectInfo.siteSlope,
        floorPlanSize: areas.gross.toFixed(0),
      });
    } catch {
      // This also writes the manual builder's local cache. A full quota must
      // not close these results before the person can save or export them.
    }
  }, [projectInfo, areas.gross, updateProjectDetails]);

  // Group items by category
  const groupedItems = useMemo(() => groupBoqByStage(items), [items]);
  const laborTotals = useMemo(() => items.filter((item) => isLaborCategory(item.category)).reduce(
    (sum, item) => ({ usd: sum.usd + item.totalUsd, zwg: sum.zwg + item.totalZwg }),
    { usd: 0, zwg: 0 },
  ), [items]);
  const includesExterior = (Array.isArray(config.scope) ? config.scope : [config.scope])
    .some((scope) => scope === 'full_house' || scope === 'exterior');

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
    field: 'materialName' | 'quantity' | 'unit' | 'unitPriceUsd',
    currentValue: string | number,
  ) => {
    setEditingState({ itemId, field, value: currentValue.toString() });
  };

  const cancelEditing = () => {
    setEditingState({ itemId: null, field: null, value: '' });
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
    if (e.key === 'Enter') saveEditing();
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
  const handleSave = async () => {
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
        const { scopes } = normalizeConfigToArrays(config);
        const hasFullHouse = scopes.includes('full_house');
        const selectedStages = scopes.filter(scope => scope !== 'full_house');
        // The projects.scope enum has no 'services' (Plumbing & Electrical
        // came later); selected_stages carries it instead.
        const projectScope = hasFullHouse || selectedStages.length !== 1 || selectedStages[0] === 'services'
          ? 'entire_house'
          : selectedStages[0];

        const draft = pending ? { ...pending, results } : newVisionSave(results, user.id);
        const details = {
          name: projectInfo.name || 'Vision Takeoff Project',
          location: locationLabel,
          scope: projectScope,
          labor_preference: config.includeLabor ? 'with_labor' : 'materials_only',
          selected_stages: !hasFullHouse && selectedStages.length > 0 ? selectedStages : null,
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
      // Show login prompt for unauthenticated users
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
        {includesExterior && (
          <p className="estimate-assumption">Exterior works use an assumed 600m² stand because the uploaded plan does not provide plot dimensions. Review or remove those lines if they do not apply.</p>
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
                      return (
                      <Fragment key={item.id}>
                      {isLaborCategory(item.category) && (index === 0 || !isLaborCategory(groupedItems[category][index - 1].category)) && <tr><th colSpan={6} scope="colgroup" className="text-left text-xs text-[var(--pw-ink-slate-500)]">Labour</th></tr>}
                      <tr className={`${item.isEdited ? 'edited' : ''} ${isEnablement ? 'enablement' : ''}`.trim()}>
                        <td className="col-material">
                          <div className="material-cell">
                            {editingState.itemId === item.id && editingState.field === 'materialName' ? (
                              <div className="edit-cell wide">
                                <input
                                  type="text"
                                  value={editingState.value}
                                  onChange={(e) => setEditingState({ ...editingState, value: e.target.value })}
                                  onKeyDown={handleKeyDown}
                                  autoFocus
                                />
                                <button onClick={saveEditing} className="edit-action save" aria-label="Save material name"><Check size={14} weight="bold" /></button>
                                <button onClick={cancelEditing} className="edit-action cancel" aria-label="Cancel editing"><X size={14} weight="bold" /></button>
                              </div>
                            ) : (
                              <button className="editable material-name" onClick={() => startEditing(item.id, 'materialName', item.materialName)}>
                                {item.materialName}<PencilSimple size={12} className="edit-icon" />
                              </button>
                            )}
                            {isEnablement && (
                              <span className="enablement-chip">Enablement Cost</span>
                            )}
                            {rate.note && (
                              <span className="calc-note">{stripEnablementTag(rate.note)}</span>
                            )}
                          </div>
                        </td>
                        <td className="col-qty" data-label="Quantity">
                          {editingState.itemId === item.id && editingState.field === 'quantity' ? (
                            <div className="edit-cell">
                              <input
                                type="number"
                                value={editingState.value}
                                onChange={(e) => setEditingState({ ...editingState, value: e.target.value })}
                                onKeyDown={handleKeyDown}
                                autoFocus
                              />
                              <button onClick={saveEditing} className="edit-action save" aria-label={`Save quantity for ${item.materialName}`}>
                                <Check size={14} weight="bold" />
                              </button>
                              <button onClick={cancelEditing} className="edit-action cancel" aria-label="Cancel quantity edit">
                                <X size={14} weight="bold" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="editable"
                              onClick={() => startEditing(item.id, 'quantity', item.quantity)}
                              aria-label={`Edit quantity for ${item.materialName}`}
                            >
                              {item.quantity.toLocaleString()}
                              <PencilSimple size={12} className="edit-icon" />
                            </button>
                          )}
                        </td>
                        <td className="col-unit" data-label="Unit">
                          {editingState.itemId === item.id && editingState.field === 'unit' ? (
                            <div className="edit-cell">
                              <input type="text" value={editingState.value} onChange={(e) => setEditingState({ ...editingState, value: e.target.value })} onKeyDown={handleKeyDown} autoFocus />
                              <button onClick={saveEditing} className="edit-action save" aria-label="Save unit"><Check size={14} weight="bold" /></button>
                              <button onClick={cancelEditing} className="edit-action cancel" aria-label="Cancel editing"><X size={14} weight="bold" /></button>
                            </div>
                          ) : (
                            <button className="editable" onClick={() => startEditing(item.id, 'unit', item.unit)}>
                              {item.unit}<PencilSimple size={12} className="edit-icon" />
                            </button>
                          )}
                        </td>
                        <td className="col-price" data-label="Unit price">
                          {editingState.itemId === item.id && editingState.field === 'unitPriceUsd' ? (
                            <div className="edit-cell">
                              <input
                                type="number"
                                step="0.01"
                                value={editingState.value}
                                onChange={(e) => setEditingState({ ...editingState, value: e.target.value })}
                                onKeyDown={handleKeyDown}
                                autoFocus
                              />
                              <button onClick={saveEditing} className="edit-action save" aria-label={`Save unit price for ${item.materialName}`}>
                                <Check size={14} weight="bold" />
                              </button>
                              <button onClick={cancelEditing} className="edit-action cancel" aria-label="Cancel unit price edit">
                                <X size={14} weight="bold" />
                              </button>
                            </div>
                          ) : (
                            <div className="price-cell">
                              <button
                                type="button"
                                className="editable"
                                onClick={() => startEditing(item.id, 'unitPriceUsd', item.unitPriceUsd)}
                                aria-label={`Edit unit price for ${item.materialName}`}
                              >
                                {formatPrice(item.unitPriceUsd, item.unitPriceZwg)}
                                <PencilSimple size={12} className="edit-icon" />
                              </button>
                              <span className="price-basis">{rate.basis}</span>
                            </div>
                          )}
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

      {/* Save Prompt Modal */}
      {showSavePrompt && (
        <div className="modal-overlay" onClick={() => setShowSavePrompt(false)}>
          <div className="save-modal" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
            <div className="modal-icon">
              <FloppyDisk size={32} weight="light" />
            </div>
            <h3>Save to Your Projects</h3>
            <p>Sign in or create an account to save this BOQ and access it anytime from your dashboard.</p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setShowSavePrompt(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => persistAndRedirect('/auth/login')}
              >
                Sign In
              </button>
              <button
                className="btn btn-accent"
                onClick={() => persistAndRedirect('/auth/signup')}
              >
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}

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

        .header-actions .btn {
          min-width: 44px;
          min-height: 44px;
          justify-content: center;
        }

        .btn {
          display: flex;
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
          width: 40px;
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
          font-size: 0.65rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--pw-ink-0369a1);
          background: rgba(125, 211, 252, 0.3);
          padding: 2px 6px;
          border-radius: 999px;
          font-weight: 600;
        }

        .editable {
          display: inline-flex;
          align-items: center;
          gap: var(--spacing-xs);
          cursor: pointer;
          padding: 2px 4px;
          margin: -2px -4px;
          border-radius: var(--radius-sm);
          color: inherit;
          background: transparent;
          border: 0;
          font: inherit;
        }

        .editable:hover {
          background: rgba(6, 20, 47, 0.04);
        }

        .editable:focus-visible,
        .remove-btn:focus-visible {
          outline: 2px solid var(--color-accent);
          outline-offset: 2px;
        }

        .editable .edit-icon {
          opacity: 0;
          color: var(--color-text-muted);
        }

        .editable:hover .edit-icon {
          opacity: 1;
        }

        .edit-cell {
          display: flex;
          align-items: center;
          gap: 4px;
        }

        .edit-cell input {
          width: 80px;
          padding: 4px 8px;
          border: 1px solid var(--color-accent);
          border-radius: var(--radius-sm);
          font-size: 0.875rem;
          text-align: right;
        }

        .edit-cell.wide input {
          width: min(240px, 42vw);
          text-align: left;
        }

        .edit-action {
          width: 24px;
          height: 24px;
          border: none;
          border-radius: var(--radius-sm);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .edit-action.save {
          background: var(--color-success);
          color: white;
        }

        .edit-action.cancel {
          background: var(--color-error);
          color: white;
        }

        .remove-btn {
          width: 28px;
          height: 28px;
          border: none;
          background: transparent;
          color: var(--color-text-muted);
          cursor: pointer;
          border-radius: var(--radius-sm);
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .remove-btn:hover {
          background: var(--color-error-bg);
          color: var(--color-error);
        }

        .footer-actions {
          display: flex;
          justify-content: space-between;
        }

        .modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(0, 0, 0, 0.5);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
        }

        .save-modal {
          background: var(--pw-fill-ffffff);
          border-radius: var(--radius-lg);
          padding: var(--spacing-xl);
          max-width: 420px;
          width: 90%;
          text-align: center;
          box-shadow: 0 24px 50px rgba(6, 20, 47, 0.24);
          animation: modalSlideUp 0.3s ease;
        }

        @keyframes modalSlideUp {
          from {
            opacity: 0;
            transform: translateY(20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        .modal-icon {
          width: 64px;
          height: 64px;
          margin: 0 auto var(--spacing-md);
          background: rgba(78, 154, 247, 0.12);
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--color-accent);
          border: 1px solid rgba(78, 154, 247, 0.2);
        }

        .save-modal h3 {
          font-size: 1.25rem;
          font-weight: 600;
          color: var(--color-text);
          margin: 0 0 var(--spacing-sm) 0;
        }

        .save-modal p {
          font-size: 0.9375rem;
          color: var(--color-text-secondary);
          margin: 0 0 var(--spacing-lg) 0;
          line-height: 1.5;
        }

        .modal-actions {
          display: flex;
          gap: var(--spacing-sm);
          justify-content: center;
          flex-wrap: wrap;
        }

        .btn-accent {
          background: var(--color-accent);
          color: white;
        }

        .btn-accent:hover {
          background: var(--color-accent-dark);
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
            padding: 10px 12px;
            border-bottom: 1px solid var(--color-border-light);
            white-space: normal;
            text-align: left;
          }
          .boq-table td::before {
            content: attr(data-label);
            color: var(--color-text-muted);
            font-size: 0.65rem;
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
          .boq-table .col-actions .remove-btn { width: 40px; height: 40px; }
          .boq-table .editable { min-height: 36px; }
          .boq-table .editable .edit-icon { opacity: 1; }
          .boq-table .edit-cell { flex-wrap: wrap; }
          .boq-table .edit-cell input { width: min(120px, 100%); min-height: 38px; }
          .boq-table .edit-action { width: 36px; height: 36px; }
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
