'use client';

import Card from '@/components/ui/Card';
import { needsExteriorChoice } from '@/lib/calculations';
import { DEFAULT_ROOF_SHAPE, ROOF_COVERINGS, ROOF_SHAPES, type RoofCovering, type RoofShape } from '@/lib/calculations/roofingOptions';
import RoofProfileIcon from '@/components/ui/RoofProfileIcon';
import RoofShapeIcon from '@/components/ui/RoofShapeIcon';
import {
  ArrowLeft,
  ArrowRight,
  House,
  Wall,
  Package,
  Users,
  Check,
} from '@phosphor-icons/react';
import {
  VisionConfig,
  BrickType,
  CementType,
  ProjectScope,
  BRICK_INFO,
  CEMENT_INFO,
  SCOPE_INFO,
  normalizeConfigToArrays,
} from '@/lib/vision/types';
import type { OptionalExtra } from '@/hooks/useVisionTakeoff';

interface ConfigurationStepProps {
  config: VisionConfig;
  groundFloorAreaM2: number;
  multiStorey?: boolean;
  onUpdate: (config: Partial<VisionConfig>) => void;
  onConfirm: () => void;
  onBack: () => void;
  /** Optional extras with their prices; unticked ones are left out of the BOQ. */
  extras?: OptionalExtra[];
  onToggleExtra?: (id: string) => void;
}

function MaterialChoices<T extends string>({ label, options, selected, info, onChange }: {
  label: string;
  options: T[];
  selected: T[];
  info: Record<T, { name: string; description: string; bricksPerSqm?: number }>;
  onChange: (choices: T[]) => void;
}) {
  const [primary, next] = selected;
  const statusId = options[0] + '-costing-status';
  const toggle = (id: T) => {
    if (!selected.includes(id)) onChange([...selected, id]);
    else if (selected.length > 1) onChange(selected.filter(value => value !== id));
  };

  return (
    <div role="group" aria-label={label}>
      <div className="material-grid">
        {options.map(id => {
          const chosen = selected.includes(id);
          const option = info[id];
          return (
            <button
              type="button" key={id} aria-pressed={chosen}
              aria-disabled={chosen && !next}
              aria-describedby={id === primary ? statusId : undefined}
              onClick={() => toggle(id)}
            >
              <span className="name">{option.name}</span>
              <span>{option.description}</span>
              {option.bricksPerSqm && <span>{option.bricksPerSqm} per m²</span>}
              {chosen && <strong><Check size={16} weight="bold" aria-hidden />
                {id === primary ? 'Primary' : 'Alternative'}
              </strong>}
            </button>
          );
        })}
      </div>
      <div role="status" id={statusId}>
        <strong>Primary for costing</strong> · {info[primary].name}
        {next && <p>If you remove {info[primary].name}, {info[next].name} becomes primary.</p>}
      </div>
      {next && (
        <label>
          Change primary {label.toLowerCase()}
          <select value={primary} onChange={event => {
            const choice = selected.find(id => id === event.target.value);
            if (choice) onChange([choice, ...selected.filter(id => id !== choice)]);
          }}>
            {options.filter(id => selected.includes(id)).map(id => <option key={id} value={id}>{info[id].name}</option>)}
          </select>
        </label>
      )}
      <style jsx>{`
        .material-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
          gap: var(--spacing-sm);
        }
        button, select {
          min-height: 44px;
          padding: 12px;
          border: 1px solid var(--color-border-light);
          border-radius: var(--radius-md);
          color: var(--color-text);
          background: var(--pw-fill-white);
          cursor: pointer;
        }
        button {
          display: flex;
          flex-direction: column;
          gap: 4px;
          text-align: left;
          font-size: 0.75rem;
          font-variant-numeric: tabular-nums;
          color: var(--color-text-secondary);
        }
        .name, label, [role="status"] { font-size: 0.875rem; color: var(--color-text); }
        .name, label { font-weight: 600; }
        button[aria-pressed="true"] {
          border-color: var(--color-estimate-action);
          background: var(--pw-fill-blue-50);
        }
        button[aria-disabled="true"] { cursor: default; }
        button strong {
          display: flex;
          gap: 4px;
          align-items: center;
          margin-top: auto;
          color: var(--pw-ink-1d4ed8);
        }
        [role="status"], label { display: block; margin-top: 12px; }
        p { margin: 4px 0 0; color: var(--color-text-secondary); }
        select { display: block; width: 100%; font-size: 16px; margin-top: 4px; }
        button:focus-visible, select:focus-visible {
          outline: 3px solid var(--color-focus-ring);
          outline-offset: 2px;
        }
        @media (hover: hover) and (pointer: fine) {
          button:hover, select:hover { border-color: var(--color-estimate-action); }
        }
      `}</style>
    </div>
  );
}

export default function ConfigurationStep({
  config,
  groundFloorAreaM2,
  multiStorey,
  onUpdate,
  onConfirm,
  onBack,
  extras = [],
  onToggleExtra,
}: ConfigurationStepProps) {
  const ticked = new Set(config.includeExtras ?? []);
  const leftOutUsd = extras.filter((extra) => !ticked.has(extra.id)).reduce((sum, extra) => sum + extra.usd, 0);
  const usd = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;
  const scopes: ProjectScope[] = ['full_house', 'substructure', 'superstructure', 'roofing', 'finishing', 'services', 'exterior'];
  const brickTypes: BrickType[] = ['common', 'farm', 'blocks_6inch', 'blocks_8inch', 'face_brick'];
  const cementTypes: CementType[] = ['cement_325', 'cement_425'];
  const { scopes: selectedScopes, brickTypes: bricks, cementTypes: cements } = normalizeConfigToArrays(config);
  // Older plans can still contain the retired semi-common option.
  if (bricks.includes('semi_common')) brickTypes.push('semi_common');
  const isFullHouseSelected = selectedScopes.includes('full_house');
  const needsExterior = needsExteriorChoice(config);

  const handleScopeToggle = (scope: ProjectScope) => {
    if (scope === 'full_house' || isFullHouseSelected) {
      onUpdate({ scope });
    } else if (!selectedScopes.includes(scope)) {
      onUpdate({ scope: [...selectedScopes, scope] });
    } else if (selectedScopes.length > 1) {
      onUpdate({ scope: selectedScopes.filter((stage) => stage !== scope) });
    }
  };

  return (
    <div className="config-step">
      <div className="step-header">
        <h1>Configure Estimate</h1>
        <p>Select materials and scope for your reviewed floor plan</p>
      </div>

      <div className="config-sections">
        <Card>
          <div className="section-header">
            <House size={22} weight="light" />
            <div><h3>Floors</h3><p>Choose the number of floors to estimate</p></div>
          </div>
          <div className="option-grid cement-grid" role="group" aria-label="Floors">
            {([1, 2] as const).map((storeys) => {
              const selected = (config.storeys ?? 1) === storeys;
              return (
                <button key={storeys} type="button" aria-pressed={selected}
                  className={`option-card ${selected ? 'selected' : ''}`}
                  onClick={() => onUpdate({ storeys, ...(storeys === 2 ? { upperFloorAreaM2: config.upperFloorAreaM2 ?? groundFloorAreaM2 } : {}) })}>
                  <div className="option-check">{selected && <Check size={16} weight="bold" />}</div>
                  <span className="option-name">{storeys === 1 ? 'Single storey' : 'Double storey'}</span>
                </button>
              );
            })}
          </div>
          {multiStorey && config.storeys === 2 && <p className="multi-select-hint">Your plan shows a stair, so we&apos;ve chosen Double storey.</p>}
          {config.storeys === 2 && <div className="upper-floor-area">
            <label htmlFor="upper-floor-area">Upper floor area (m²)</label>
            <input id="upper-floor-area" type="number" min="0.1" step="0.1"
              value={config.upperFloorAreaM2 ?? ''}
              placeholder={String(groundFloorAreaM2)}
              aria-describedby="upper-floor-hint"
              onChange={(event) => {
                const area = event.target.valueAsNumber;
                onUpdate({ upperFloorAreaM2: Number.isFinite(area) && area > 0 ? area : undefined });
              }} />
            <p id="upper-floor-hint">Usually about the same as the ground floor. Change it if your plan says otherwise.</p>
          </div>}
        </Card>

        {/* Scope Selection */}
        <div id="vision-scope-selection" tabIndex={-1} style={{ scrollMarginTop: 120 }}>
          <Card>
          <div className="section-header">
            <span className="icon-tile shrink-0 rounded-lg p-2"><House size={22} weight="duotone" aria-hidden /></span>
            <div>
              <h3 id="scope-heading">Project Scope</h3>
              <p id="scope-hint">Choose Full House or select one or more stages. Keep at least one selected.</p>
            </div>
          </div>

          <div className="option-grid scope-grid" role="group" aria-labelledby="scope-heading" aria-describedby="scope-hint">
            {scopes.map((scope) => {
              const isSelected = selectedScopes.includes(scope);
              return (
                <button
                  key={scope}
                  type="button"
                  aria-pressed={isSelected}
                  className={`option-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => handleScopeToggle(scope)}
                >
                  <div className="option-check">
                    {isSelected && <Check size={16} weight="bold" />}
                  </div>
                  <span className="option-name">{SCOPE_INFO[scope].name}</span>
                  <span className="option-desc">{SCOPE_INFO[scope].description}</span>
                  {scope === 'full_house' && (
                    <span className="option-hint">Selects all stages</span>
                  )}
                </button>
              );
            })}
          </div>
          <div role="status">
            {needsExterior && (
              <a className="scope-link" href="#extra-boundary">
                Choose a boundary wall or paving for External Work
              </a>
            )}
          </div>
          </Card>
        </div>

        <Card>
          <div className="section-header">
            <span className="icon-tile shrink-0 rounded-lg p-2"><Wall size={22} weight="duotone" aria-hidden /></span>
            <div>
              <h3>Wall Material</h3>
              <p>Choose a primary wall material. Adding alternatives leaves quantities and costs unchanged.</p>
              {bricks[0] === 'face_brick' && <p>Face brick covers the outside. Foundations, backing and inside walls use common brick.</p>}
            </div>
          </div>
          <MaterialChoices label="Wall material" options={brickTypes} selected={bricks} info={BRICK_INFO}
            onChange={brickType => onUpdate({ brickType })} />
        </Card>

        <Card>
          <div className="section-header">
            <span className="icon-tile shrink-0 rounded-lg p-2"><Package size={22} weight="duotone" aria-hidden /></span>
            <div>
              <h3>Cement Type</h3>
              <p>The primary grade sets the price for mortar and concrete. You can keep the other as an alternative.</p>
            </div>
          </div>
          <MaterialChoices label="Cement grade" options={cementTypes} selected={cements} info={CEMENT_INFO}
            onChange={cementType => onUpdate({ cementType })} />
        </Card>

        {(isFullHouseSelected || selectedScopes.includes('roofing')) && <Card>
          <div className="section-header"><House size={22} weight="light" /><div><h3>Roof</h3><p>Choose the shape and the covering to cost</p></div></div>
          <div className="mb-3 grid gap-2 sm:grid-cols-3" role="group" aria-label="Roof shape">
            {(Object.entries(ROOF_SHAPES) as [RoofShape, (typeof ROOF_SHAPES)[RoofShape]][]).map(([id, option]) => (
              <button key={id} type="button" onClick={() => onUpdate({ roofShape: id })}
                aria-pressed={(config.roofShape || DEFAULT_ROOF_SHAPE) === id}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left ${(config.roofShape || DEFAULT_ROOF_SHAPE) === id ? 'border-blue-500 bg-[var(--pw-fill-blue-50)]' : 'border-[var(--pw-line-slate-200)] bg-[var(--pw-fill-white)]'}`}>
                <RoofShapeIcon shape={id} className="mt-0.5 h-6 w-12 shrink-0 text-[var(--pw-ink-slate-700)]" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[var(--pw-ink-slate-900)]">{option.label}</span>
                  <span className="mt-1 block text-xs text-[var(--pw-ink-slate-600)]">{option.description}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Roof covering">
            {(Object.entries(ROOF_COVERINGS) as [RoofCovering, (typeof ROOF_COVERINGS)[RoofCovering]][]).map(([id, option]) => (
              <button key={id} type="button" onClick={() => onUpdate({ roofCovering: id })}
                aria-pressed={(config.roofCovering || 'ibr_05') === id}
                className={`flex items-start gap-3 rounded-xl border p-3 text-left ${(config.roofCovering || 'ibr_05') === id ? 'border-blue-500 bg-[var(--pw-fill-blue-50)]' : 'border-[var(--pw-line-slate-200)] bg-[var(--pw-fill-white)]'}`}>
                <RoofProfileIcon covering={id} className="mt-0.5 h-6 w-12 shrink-0 text-[var(--pw-ink-slate-700)]" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[var(--pw-ink-slate-900)]">{option.label}</span>
                  <span className="mt-1 block text-xs text-[var(--pw-ink-slate-600)]">{option.description}</span>
                </span>
              </button>
            ))}
          </div>
          {config.roofCovering === 'concrete_tile' && <p className="mt-3 rounded-lg bg-[var(--pw-fill-amber-50)] p-3 text-xs text-[var(--pw-ink-amber-900)]">Concrete tiles need a roof structure designed for their weight. Confirm timber sizes, spacing, fixings and ridge pieces with a local roof designer and supplier.</p>}
        </Card>}

        {/* Labor Toggle */}
        <Card>
          <div className="section-header">
            <Users size={22} weight="light" />
            <div>
              <h3>Include Labor</h3>
              <p>Add estimated labor costs to the BOQ</p>
            </div>
          </div>

          <div className="labor-toggle">
            <button
              className={`toggle-btn ${config.includeLabor ? 'selected' : ''}`}
              onClick={() => onUpdate({ includeLabor: true })}
            >
              <div className="option-check">
                {config.includeLabor && <Check size={16} weight="bold" />}
              </div>
              <span>Materials + Labor</span>
              <span className="toggle-desc">Full project cost including workers</span>
            </button>

            <button
              className={`toggle-btn ${!config.includeLabor ? 'selected' : ''}`}
              onClick={() => onUpdate({ includeLabor: false })}
            >
              <div className="option-check">
                {!config.includeLabor && <Check size={16} weight="bold" />}
              </div>
              <span>Materials Only</span>
              <span className="toggle-desc">Just building materials cost</span>
            </button>
          </div>
        </Card>
        {extras.length > 0 && onToggleExtra && <Card>
          <div className="section-header">
            <span className="icon-tile shrink-0 rounded-lg p-2"><Package size={22} weight="duotone" aria-hidden /></span>
            <div>
              <h3>Which extras do you need?</h3>
              <p>Tick only what you want priced now{config.includeLabor ? ', labour included' : ''}. You can add the rest later.</p>
            </div>
          </div>
          {(['site', 'house'] as const).map((group) => {
            const rows = extras.filter((extra) => extra.group === group);
            if (rows.length === 0) return null;
            return (
              <div key={group} className="extras-group">
                <p className="extras-heading">{group === 'site' ? 'Site setup' : 'Extras in the house plan'}</p>
                {rows.map((extra) => (
                  <label key={extra.id} className="extra-row">
                    <input id={`extra-${extra.id}`} type="checkbox" checked={ticked.has(extra.id)} onChange={() => onToggleExtra(extra.id)} />
                    <span className="extra-text">
                      <strong>{extra.label}</strong>
                      <small>{extra.why}</small>
                    </span>
                    <span className="extra-price">{usd(extra.usd)}</span>
                  </label>
                ))}
              </div>
            );
          })}
          <p className="extras-total">{leftOutUsd > 0 ? `Left out of this BOQ: ${usd(leftOutUsd)}. You can still add any of it later.` : 'Everything is included.'}</p>
        </Card>}
        {config.includeLabor && <Card>
          <div className="section-header"><Users size={22} weight="light" /><div><h3>Labour by trade</h3><p>Priced the way builders quote: per m² of floor for building, plastering and roofing, per m² tiled, per metre of boundary wall; plumbing, electrical, painting and paving as a share of their materials. Change any rate in the BOQ.</p></div></div>
        </Card>}
      </div>

      {needsExterior && (
        <p id="exterior-required" className="scope-notice">
          External Work needs at least one item. Choose a boundary wall or paving above.
          <a className="scope-link" href="#vision-scope-selection">Change project scope</a>
        </p>
      )}
      <div className="form-actions">
        <button className="btn btn-secondary" onClick={onBack}>
          <ArrowLeft size={18} weight="bold" />
          Back
        </button>

        <button type="button" className="btn btn-primary" onClick={onConfirm}
          disabled={needsExterior} aria-describedby={needsExterior ? 'exterior-required' : undefined}>
          Generate BOQ
          <ArrowRight size={18} weight="bold" />
        </button>
      </div>

      <style jsx>{`
        .upper-floor-area { display: grid; gap: 8px; margin-top: var(--spacing-md); }
        .upper-floor-area label { font-size: 0.875rem; font-weight: 600; color: var(--color-text); }
        .upper-floor-area input { width: 100%; max-width: 240px; min-height: 44px; padding: 10px 12px; border: 1px solid var(--color-border-light); border-radius: var(--radius-md); background: var(--pw-fill-ffffff); color: var(--color-text); }
        .upper-floor-area input:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
        .upper-floor-area p { margin: 0; font-size: 0.875rem; color: var(--color-text-secondary); }
        .extras-group { margin-top: 12px; }
        .extras-heading { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--pw-ink-64748b); margin: 0 0 6px; }
        .extra-row { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; min-height: 44px; padding: 10px 0; border-bottom: 1px solid var(--pw-line-e2e8f0); cursor: pointer; }
        .extra-row input { width: 20px; height: 20px; accent-color: var(--color-estimate-action); scroll-margin-top: 120px; }
        .extra-text { display: grid; gap: 2px; min-width: 0; }
        .extra-text strong { font-size: 0.9rem; color: var(--color-text); }
        .extra-text small { font-size: 0.76rem; color: var(--pw-ink-64748b); line-height: 1.35; }
        .extra-price { font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--color-heading); }
        .extras-total { margin: 12px 0 0; font-size: 0.82rem; font-weight: 600; color: var(--pw-ink-475569); }
        .config-step {
          --color-accent: var(--color-estimate-action);
          max-width: 800px;
          margin: 0 auto;
        }

        .step-header {
          text-align: center;
          margin-bottom: var(--spacing-xl);
        }

        .step-header h1 {
          font-size: 1.5rem;
          font-weight: 600;
          color: var(--color-text);
          margin: 0 0 var(--spacing-xs) 0;
        }

        .step-header p {
          font-size: 1rem;
          color: var(--color-text-secondary);
          margin: 0;
        }

        .config-sections {
          display: flex;
          flex-direction: column;
          gap: var(--spacing-lg);
          margin-bottom: var(--spacing-xl);
        }

        .section-header {
          display: flex;
          align-items: flex-start;
          gap: var(--spacing-md);
          margin-bottom: var(--spacing-md);
          color: var(--color-accent);
        }

        .section-header h3 {
          font-size: 1rem;
          font-weight: 600;
          color: var(--color-text);
          margin: 0;
        }

        .section-header p {
          font-size: 0.875rem;
          color: var(--color-text-secondary);
          margin: 0;
        }

        .option-grid {
          display: grid;
          gap: var(--spacing-sm);
        }

        .scope-grid {
          grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        }

        .cement-grid {
          grid-template-columns: repeat(2, 1fr);
        }

        .option-card {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: var(--spacing-xs);
          padding: var(--spacing-md);
          background: var(--pw-fill-ffffff);
          border: 1px solid var(--color-border-light);
          border-radius: var(--radius-md);
          cursor: pointer;
          transition: all 0.2s ease;
          text-align: left;
        }

        @media (hover: hover) and (pointer: fine) {
          .option-card:hover { border-color: var(--color-accent); }
        }

        .option-card.selected {
          border-color: var(--color-accent);
          background: rgba(78, 154, 247, 0.12);
        }

        .option-check {
          position: absolute;
          top: var(--spacing-sm);
          right: var(--spacing-sm);
          width: 20px;
          height: 20px;
          border-radius: var(--radius-full);
          border: 2px solid var(--color-border-light);
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s ease;
        }

        .option-card.selected .option-check {
          background: var(--color-accent);
          border-color: var(--color-accent);
          color: white;
        }

        .option-name {
          font-size: 0.875rem;
          font-weight: 500;
          color: var(--color-text);
        }

        .option-desc {
          font-size: 0.75rem;
          color: var(--color-text-muted);
          line-height: 1.4;
        }

        .option-hint {
          font-size: 0.75rem;
          color: var(--color-heading);
          font-weight: 500;
        }

        .scope-grid .option-name { padding-right: 20px; }
        .scope-notice { font-size: 0.875rem; color: var(--color-text); }
        .scope-link {
          display: flex;
          width: fit-content;
          align-items: center;
          min-height: 44px;
          font-size: 0.875rem;
          text-decoration: underline;
          color: var(--pw-ink-1d4ed8);
        }
        .scope-link:focus-visible, .option-card:focus-visible, .extra-row input:focus-visible, .btn:focus-visible {
          outline: 3px solid var(--color-focus-ring);
          outline-offset: 2px;
        }

        .multi-select-hint {
          font-size: 0.75rem;
          color: var(--color-text-muted);
          margin: var(--spacing-sm) 0 0 0;
          font-style: italic;
        }

        .labor-toggle {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: var(--spacing-sm);
        }

        .toggle-btn {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: var(--spacing-xs);
          padding: var(--spacing-md);
          background: rgba(6, 20, 47, 0.02);
          border: 1px solid var(--color-border-light);
          border-radius: var(--radius-md);
          cursor: pointer;
          transition: all 0.2s ease;
          text-align: left;
        }

        .toggle-btn:hover {
          border-color: var(--color-accent);
        }

        .toggle-btn.selected {
          border-color: var(--color-accent);
          background: rgba(78, 154, 247, 0.12);
        }

        .toggle-btn span:first-of-type {
          font-size: 0.875rem;
          font-weight: 500;
          color: var(--color-text);
        }

        .toggle-desc {
          font-size: 0.75rem;
          color: var(--color-text-muted);
        }

        .form-actions {
          display: flex;
          justify-content: space-between;
          gap: var(--spacing-md);
          margin-top: var(--spacing-xl);
        }

        .btn {
          display: flex;
          min-height: 44px;
          align-items: center;
          gap: var(--spacing-sm);
          padding: var(--spacing-sm) var(--spacing-lg);
          border-radius: var(--radius-md);
          font-size: 0.9375rem;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s ease;
          border: none;
        }

        .btn-primary {
          background: var(--color-estimate-action);
          color: white;
        }

        @media (hover: hover) and (pointer: fine) {
          .btn-primary:enabled:hover { background: var(--color-accent-dark); }
        }

        .btn-primary:disabled {
          cursor: not-allowed;
          opacity: 0.5;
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

        @media (prefers-reduced-motion: reduce) {
          .option-card, .option-check, .toggle-btn, .btn { transition: none; }
        }

        @media (max-width: 640px) {
          .btn { padding: 8px 12px; }
          .cement-grid,
          .labor-toggle {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
