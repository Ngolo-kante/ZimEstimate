'use client';

// How far the budget goes, stage by stage.
//
// One list rather than five tinted cards: each stage is a row with a status
// mark, what it includes, its cost and how much of it the budget covers. A
// row opens to show the stage's main materials, so "Roofing $2,175" can be
// checked against what is in it without generating the whole BOQ. Rows
// start closed — the list is a summary first — except the stage the money
// runs out in, which is the one people want to look at.
//
// Each row also says where that stage stands: still to build, already built,
// or not now. People here often build over years; a budget that starts at the
// roof should not be spent on the foundation first.

import { useState } from 'react';
import { CaretDown, CheckCircle, Circle, CircleHalf } from '@phosphor-icons/react';
import { displayCoverage, isPricedLine, type StageId, type StageReachRow, type StageStatus } from '@/lib/estimators/stageBudgetEstimator';

const STATUS_OPTIONS: { value: StageStatus; label: string }[] = [
  { value: 'build', label: 'To build' },
  { value: 'built', label: 'Already built' },
  { value: 'skip', label: 'Not now' },
];

export interface StageLine {
  category: string;
  materialName: string;
  quantity: number;
  unit: string;
  unitPriceUsd: number;
  totalUsd: number;
}

/** What each stage covers, in a phrase — from what the calculator puts in it. */
const STAGE_SUMMARY: Record<string, string> = {
  substructure: 'Hardcore, foundation concrete and walls, DPC and slab mesh',
  superstructure: 'Wall bricks and mortar, brickforce and ring-beam steel',
  roofing: 'Roof covering, roof timber, fixings and fascia',
  finishing: 'Plaster, paint, tiles, ceiling, doors and windows, plus plumbing and electrical',
  exterior: 'Boundary wall, gates and paving',
};

const SHOWN_LINES = 6;

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const qty = (n: number) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 });
/** "per 50kg bag" → "bags", "per cube" → "cubes", "each" → "" — as people say them. */
function unitLabel(unit: string, quantity: number): string {
  const base = unit.replace(/^per\s+/i, '').replace(/^\d+\s*kg\s+/i, '').trim();
  if (/^each$/i.test(base)) return '';
  if (Math.abs(quantity - 1) < 1e-9 || /m²|m³|m$|kg$|l$/i.test(base)) return base;
  return /(bag|cube|roll|sheet|length|litre|trip|day|lot)$/i.test(base) ? `${base}s` : base;
}

export default function StageReachList({ rows, lines, reachableStageId, onStatusChange }: {
  reachableStageId: StageId | null;
  rows: StageReachRow[];
  lines: StageLine[];
  /** Omit to show the list without the choices (e.g. a shared, read-only view). */
  onStatusChange?: (id: StageId, status: StageStatus) => void;
}) {
  const firstShort = rows.find((row) => row.status === 'build' && !row.deferred && !row.affordable)?.id ?? null;
  const buildCount = rows.filter((row) => row.status === 'build').length;
  const [open, setOpen] = useState<Set<string>>(() => new Set(firstShort ? [firstShort] : []));

  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  return (
    <ol className="stages">
      {rows.map((row) => {
        const leftToAddLater = row.deferred;
        const pct = displayCoverage(row.coveragePercent);
        // An emptied stage has nothing to cover, so it gets no coverage badge.
        const state = row.status === 'built' ? 'built'
          : row.status === 'skip' || leftToAddLater ? 'later'
          : row.quotesPending ? 'pending'
          : row.affordable ? 'covered' : pct > 0 ? 'partial' : 'short';
        const stageLines = lines
          // The interior row carries the plumbing and electrical lines too.
          .filter((line) => (line.category === row.id || (row.id === 'finishing' && line.category === 'services')) && isPricedLine(line))
          .sort((a, b) => b.totalUsd - a.totalUsd);
        const isOpen = open.has(row.id);
        const panelId = `stage-panel-${row.id}`;

        return (
          <li key={row.id} className={`stage ${state}`}>
            <button type="button" className="head" onClick={() => toggle(row.id)} aria-expanded={isOpen} aria-controls={panelId}>
              <span className="mark" aria-hidden="true">
                {state === 'covered' || state === 'built' ? <CheckCircle size={20} weight="fill" /> : state === 'partial' ? <CircleHalf size={20} weight="fill" /> : <Circle size={20} />}
              </span>
              <span className="copy">
                <span className="name">{row.label}{row.id === reachableStageId && ' · Funded through here'}</span>
                <span className="summary">{STAGE_SUMMARY[row.id] ?? ''}</span>
              </span>
              <span className="figures">
                <span className={`cost${leftToAddLater ? ' deferred-cost' : ''}`}>{leftToAddLater ? 'Left to add later' : row.quotes.length && !row.stageCostUsd ? '—' : usd(row.stageCostUsd)}</span>
                {!leftToAddLater && <span className={`pill ${state}`}>
                  {state === 'pending' ? (row.quotes.length ? 'Quote needed' : 'Awaiting quotes')
                    : state === 'built' ? 'Already built' : state === 'later' ? 'Not now' : state === 'covered' ? 'Covered' : state === 'partial' ? `${pct}% covered` : 'Not covered'}
                </span>}
              </span>
              <CaretDown size={16} weight="bold" className={`caret ${isOpen ? 'up' : ''}`} aria-hidden="true" />
            </button>

            {row.quotes.length > 0 && (
              <p className="quote">
                {row.stageCostUsd > 0 && <>Priced subtotal {usd(row.stageCostUsd)}. </>}
                <strong>Add from your quote</strong> · {row.quotes.join(', ')}
              </p>
            )}

            {state === 'partial' && (
              <div className="track" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
            )}

            {row.parts && (
              <ul className="parts" aria-label={`${row.label} is made up of`}>
                {row.parts.map((part) => (
                  <li key={part.label}><span>{part.label}</span><strong>{usd(part.usd)}</strong></li>
                ))}
              </ul>
            )}

            {onStatusChange && (
              <div className="status" role="radiogroup" aria-label={`${row.label}: where this stage stands`}>
                {STATUS_OPTIONS.map((option) => {
                  // One stage has to stay on the budget, or there is nothing to estimate.
                  const locked = option.value !== 'build' && row.status === 'build' && buildCount === 1;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={row.status === option.value}
                      disabled={locked}
                      title={locked ? 'Keep at least one stage to build' : undefined}
                      className={row.status === option.value ? 'on' : ''}
                      onClick={() => onStatusChange(row.id, option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            )}

            {isOpen && (
              <div className="panel" id={panelId}>
                <p className="panel-summary">{STAGE_SUMMARY[row.id] ?? ''}</p>
                {stageLines.length === 0 ? (
                  <p className="muted">No priced materials in this stage.</p>
                ) : (
                  <>
                    <ul>
                      {stageLines.slice(0, SHOWN_LINES).map((line) => (
                        <li key={line.materialName}>
                          <span className="item">{line.materialName}</span>
                          <span className="amount">{qty(line.quantity)} {unitLabel(line.unit, line.quantity)}</span>
                          <span className="price">{usd(line.totalUsd)}</span>
                        </li>
                      ))}
                    </ul>
                    {stageLines.length > SHOWN_LINES && (
                      <p className="muted">+ {stageLines.length - SHOWN_LINES} more — Generate BOQ lists every line.</p>
                    )}
                  </>
                )}
              </div>
            )}
          </li>
        );
      })}

      <style jsx>{`
        .parts {
          list-style: none;
          margin: 0 0 8px;
          padding: 0 16px 0 46px;
          display: grid;
          gap: 4px;
        }
        .parts li {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          font-size: 0.8rem;
          color: var(--color-detail);
        }
        .parts strong {
          color: var(--color-text);
          font-weight: 600;
        }
        .stages { list-style: none; margin: 0; padding: 0; border: 1px solid var(--color-divider); border-radius: 14px; background: var(--color-surface-raised); overflow: hidden; }
        .stage + .stage { border-top: 1px solid var(--color-stage-divider); }
        .head {
          display: grid; grid-template-columns: 22px minmax(0, 1fr) auto 16px; align-items: center; gap: 12px;
          width: 100%; padding: 14px 16px; border: none; background: none; text-align: left; cursor: pointer; color: inherit; font: inherit;
        }
@media (hover: hover) and (pointer: fine) {
    .head:hover {     background: var(--color-surface-subtle); }
}
        .head:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: -2px; }
        .mark { display: inline-flex; }
        .covered .mark { color: var(--color-success); }
        .partial .mark { color: var(--color-budget-partial); }
        .short .mark { color: var(--color-stage-unfunded-mark); }
        .copy { display: grid; gap: 2px; min-width: 0; }
        .name { font-size: 0.92rem; font-weight: 700; color: var(--color-heading); }
        .summary { font-size: 0.76rem; color: var(--color-text-muted); line-height: 1.4; }
        .figures { display: grid; justify-items: end; gap: 4px; }
        .cost { font-size: 0.95rem; font-weight: 800; color: var(--color-heading); font-variant-numeric: tabular-nums; }
        .cost, .price, .parts strong { white-space: nowrap; }
        .cost.deferred-cost { color: var(--color-text-secondary); font-size: 0.75rem; font-weight: 500; }
        .quote { margin: 0 12px 12px; font-size: 0.875rem; overflow-wrap: anywhere; }
        .pill.pending { color: var(--color-admin-badge-ink); background: var(--color-budget-warning-wash); }
        .pill { font-size: 0.75rem; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
        .pill.covered { color: var(--color-success-fg); background: var(--color-verified-bg); }
        .pill.partial { color: var(--color-admin-badge-ink); background: var(--color-budget-warning-wash); }
        .pill.short { color: var(--color-text-secondary); background: var(--color-surface-quiet); }
        .short .name, .short .cost { color: var(--color-text-secondary); }
        .built .mark { color: var(--color-disabled); }
        .later .mark { color: var(--color-stage-unfunded-mark); }
        .built .name, .built .cost, .later .name, .later .cost { color: var(--color-detail); }
        .built .cost { text-decoration: line-through; }
        .pill.built { color: var(--color-detail); background: var(--color-divider); }
        .pill.later { color: var(--color-text-secondary); background: var(--color-surface-quiet); }
        .status { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 16px 12px 50px; }
        .status button {
          min-height: 44px; padding: 4px 10px; border: 1px solid var(--color-divider); border-radius: 999px; background: var(--color-surface-raised);
          font: inherit; font-size: 0.75rem; font-weight: 600; color: var(--color-detail); cursor: pointer;
        }
        .status button.on { border-color: var(--color-focus-ring); background: var(--color-info-bg); color: var(--color-budget-selected-text); }
        .status button:disabled { opacity: 0.45; cursor: not-allowed; }
        .status button:focus-visible { outline: 2px solid var(--color-focus-ring); outline-offset: 2px; }
        :global(.caret) { color: var(--color-disabled); transition: none; }
        :global(.caret.up) { transform: rotate(180deg); }
        .track { height: 4px; margin: -4px 16px 12px 50px; border-radius: 999px; background: var(--color-surface-quiet); overflow: hidden; }
        .track span { display: block; height: 100%; border-radius: inherit; background: var(--color-warning); }
        .panel { padding: 0 16px 14px 50px; }
        .panel-summary { display: none; }
        .panel ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
        .panel li { display: grid; grid-template-columns: minmax(0, 1fr) auto 72px; gap: 10px; font-size: 0.8rem; color: var(--color-text); }
        .item { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .amount { color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
        .price { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
        .muted { margin: 8px 0 0; font-size: 0.76rem; color: var(--color-text-muted); }
        @media (max-width: 520px) {
          .head { gap: 8px; padding: 12px; }
          .status { padding: 0 12px 12px; }
          .name { overflow-wrap: anywhere; }
          .track { margin-left: 44px; margin-right: 12px; }
          .panel { padding: 0 12px 12px 44px; }
          .panel li { grid-template-columns: minmax(0, 1fr) auto; }
          /* On a phone the closed list stays one short row per stage; what a
             stage includes shows once it is opened. */
          .summary { display: none; }
          .panel-summary { display: block; margin: 0 0 8px; font-size: 0.76rem; color: var(--color-text-muted); }
          .amount { display: none; }
        }
      `}</style>
    </ol>
  );
}
