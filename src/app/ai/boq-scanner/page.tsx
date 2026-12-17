'use client';

// ─── BOQ Scanner ──────────────────────────────────────────────────────────────
// Photograph a written bill of quantities and manage it here.
//
// Replaces a page that looked like this one and did nothing: it ran timed fake
// progress and returned the same hardcoded supplier quote whatever you
// uploaded, then navigated to /boq/new with query parameters the builder does
// not read, so even the invented items were discarded. A convincing demo next
// to a real feature under the same "AI Tools" heading.
//
// Different job from Vision Takeoff. That derives quantities the user does not
// have by measuring a drawing; this transcribes numbers that already exist on
// paper. So there is no inference here, the source image stays on screen beside
// the rows, and anything the model found hard to read is flagged for checking
// against the document in the user's hand.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import MainLayout from '@/components/layout/MainLayout';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/components/providers/AuthProvider';
import { validateDocumentFile } from '@/lib/documentFiles';
import BrickLoader from '@/components/ui/BrickLoader';
import WorkflowProgress from '@/components/boq/WorkflowProgress';
import { readEstimateHandoff } from '@/lib/estimateHandoff';
import { hasSupabaseConfig, supabase } from '@/lib/supabase';
import {
  clearScanSave, pruneScanSaves, resumeScanSave, scanAuthUrl, writeScanSave,
  type ScanAttempt, type ScanReview,
} from '@/lib/vision/pendingScanSave';
import PdfViewer from '@/components/ui/PdfViewer';
import { prepareImageForUpload } from '@/lib/compressImage';
import type { ScannedBoq } from '@/lib/vision/boq-scan';
import {
  currencyDescription, formatSubtotal, priceSummary, rateDescription, reviewItems,
  scanCurrency, usdRate, type ReviewItem,
} from '@/lib/quotes/scanCurrency';
import { captureProductEvent } from '@/lib/productAnalytics';
import {
  ArrowLeft, UploadSimple, Camera, Trash, Warning, CircleNotch, FloppyDisk,
} from '@phosphor-icons/react';

type Stage = 'upload' | 'scanning' | 'review';

/** Below this a line is called out for checking against the paper. */
const REVIEW_THRESHOLD = 70;

function BoqScannerContent() {
  const router = useRouter();
  const { success, error: showError } = useToast();
  const { user, isLoading } = useAuth();
  const ownerId = user?.id;
  const currentOwner = useRef(ownerId);
  useEffect(() => {
    currentOwner.current = ownerId;
    return () => { currentOwner.current = undefined; };
  }, [ownerId]);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const [stage, setStage] = useState<Stage>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [currency, setCurrency] = useState(() => scanCurrency({}));
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [projectName, setProjectName] = useState('');
  const [projectLocation, setProjectLocation] = useState('');
  const handoffRead = useRef(false);
  useEffect(() => {
    if (handoffRead.current) return;
    handoffRead.current = true;
    pruneScanSaves();
    if (new URLSearchParams(window.location.search).has('resume')) return;
    const details = readEstimateHandoff('photo');
    if (details) { setProjectName(details.name); setProjectLocation(details.location); }
  }, []);
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  const [attempt, setAttempt] = useState<ScanAttempt | null>(null);
  const [saveWarning, setSaveWarning] = useState('');
  const accountChanged = attempt && attempt.ownerId !== ownerId;

  const { subtotal, unpriced } = priceSummary(items, currency);
  const needsReview = useMemo(
    () => items.filter((i) => i.confidence < REVIEW_THRESHOLD).length,
    [items],
  );

  useEffect(() => {
    if (!file) { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const chooseFile = useCallback(async (chosen: File) => {
    // Shrunk before the size check, so a large phone photo is accepted rather
    // than refused; the AI still gets enough detail to read every line.
    const file = await prepareImageForUpload(chosen, 'reading');
    const error = validateDocumentFile(file);
    if (error) { showError(error); return; }
    setFile(file);
  }, [showError]);

  const runScan = useCallback(async () => {
    if (!file) return;
    setStage('scanning');

    try {
      // Scanning does not require an account — only Save does, below. Sent
      // when a session exists purely for attribution; the endpoint itself
      // does not require it.
      const accessToken = hasSupabaseConfig
        ? (await supabase.auth.getSession()).data.session?.access_token
        : undefined;

      const form = new FormData();
      form.append('file', file);

      const response = await fetch('/api/vision/scan-boq', {
        method: 'POST',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        body: form,
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error || 'Could not read that document.');

      const scanned = result.data as ScannedBoq;
      setCurrency(scanCurrency(scanned));
      setItems(reviewItems(scanned.items));
      setProjectName(current => current || scanned.title || scanned.supplierName || '');

      if (scanned.notABoq) {
        // Kept on the upload step with the file still selected, so retrying with
        // a better photo does not mean starting over.
        showError('We could not find a bill of quantities in that image. Try a clearer photo.');
        captureProductEvent('ai_scan_used', { tool: 'boq_scanner', file_kind: file.type === 'application/pdf' ? 'pdf' : 'image', outcome: 'nothing_found' });
        setStage('upload');
        return;
      }
      captureProductEvent('ai_scan_used', { tool: 'boq_scanner', file_kind: file.type === 'application/pdf' ? 'pdf' : 'image', outcome: 'success', lines: scanned.items.length });
      setStage('review');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not read that document.');
      captureProductEvent('ai_scan_used', { tool: 'boq_scanner', file_kind: file.type === 'application/pdf' ? 'pdf' : 'image', outcome: 'failed' });
      setStage('upload');
    }
  }, [file, showError]);

  const updateItem = (index: number, patch: Partial<ReviewItem>) => {
    setItems((current) =>
      current.map((item, i) =>
        i === index
          // Editing a line means a human has read it, so it stops being flagged.
          ? { ...item, ...patch, confidence: 100, note: undefined }
          : item,
      ),
    );
  };

  const runSave = useCallback(async (review: ScanReview, target: ScanAttempt) => {
    if (saving.current) return;
    saving.current = true;
    setIsSaving(true);
    setSaveWarning('');
    setAttempt(target);
    let recoveryLost = false;
    try {
      const projectId = await writeScanSave(review, target, () => currentOwner.current, next => {
        recoveryLost = !!target.returnId && !next.returnId;
        setAttempt(next);
      });
      if (currentOwner.current === target.ownerId) {
        success('Scanned BOQ saved.');
        router.replace(`/projects?saved=${encodeURIComponent(projectId)}&refresh=1`);
        return;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save this BOQ. Please retry.';
      setSaveWarning(recoveryLost ? message + ' Keep this page open to retry. Your browser could not store the project ID.' : message);
    }
    saving.current = false;
    setIsSaving(false);
  }, [router, success]);

  const handleSave = () => {
    if (saving.current || isLoading || accountChanged || !items.length) return;
    const review = { projectName, projectLocation, currency, items };
    if (ownerId) {
      void runSave(review, attempt ?? { ownerId, projectId: null });
      return;
    }

    try {
      const url = scanAuthUrl(review);
      if (!url) {
        setSaveWarning('Your browser could not store this review. Keep this page open. Allow storage or use another tab to sign in, then save again.');
        return;
      }
      saving.current = true;
      setIsSaving(true);
      router.replace(url);
    } catch (err) {
      setSaveWarning(err instanceof Error ? err.message : 'Could not prepare your scan for sign-in.');
    }
  };

  useEffect(() => {
    if (isLoading || !ownerId || stage !== 'upload' || file) return;
    const controller = new AbortController();
    const { signal } = controller;
    resumeScanSave(window.location.search, ownerId, signal).then(resumed => {
      if (signal.aborted || !resumed) return;
      const { review, attempt, autoSave } = resumed;
      setProjectName(review.projectName);
      setProjectLocation(review.projectLocation);
      setCurrency(review.currency);
      setItems(review.items);
      setAttempt(attempt);
      setStage('review');
      if (autoSave) void runSave(review, attempt);
      else setSaveWarning('Review your figures and check Projects before retrying this save.');
    }).catch(() => {
      if (!signal.aborted) showError('Allow browser storage and reload this link to recover your scan.');
    });
    return () => controller.abort();
  }, [file, isLoading, ownerId, runSave, showError, stage]);

  const startOver = () => {
    if (attempt?.returnId) clearScanSave(attempt.returnId);
    if (new URLSearchParams(window.location.search).has('resume')) {
      window.history.replaceState(null, '', '/ai/boq-scanner');
    }
    setAttempt(null);
    setSaveWarning('');
    setStage('upload');
    setItems([]);
    setCurrency(scanCurrency({}));
    setProjectName('');
    setProjectLocation('');
  };

  return (
    <div className="wrap">
      <Link href="/ai" className="crumb"><ArrowLeft size={16} /> Start from what you have</Link>

      <header className="head">
        <h1>Scan an existing quote</h1>
        <p>
          Photograph a bill of quantities — handwritten on site or printed — and it becomes a
          project you can manage. Figures are read from the page, never estimated.
        </p>
      </header>

      <WorkflowProgress
        currentStep={isSaving ? 2 : stage === 'review' ? 1 : 0}
        maxStepReached={stage === 'review' ? 1 : 0}
        steps={[{ id: 'upload', label: 'Choose file' }, { id: 'review', label: 'Review figures' }, { id: 'save', label: 'Save project' }]}
      />
      {projectName && stage !== 'review' && <p className="notice">For {projectName}{projectLocation ? ` · ${projectLocation}` : ''}</p>}
      {stage !== 'review' && (
        <section className="upload-card">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) chooseFile(f); }}
          />

          {previewUrl ? (
            /* PdfViewer, not an <iframe>: Chrome on Android has no built-in PDF
               viewer, so the iframe preview was blank on most phones. The file
               is passed rather than its blob: URL, which production's CSP
               would not let PDF.js fetch. */
            file?.type === 'application/pdf' ? <PdfViewer source={file} title="PDF to scan" height="60vh" /> :
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={previewUrl} alt="The document to scan" className="preview" />
          ) : file ? (
            <p className="file-name">{file.name}</p>
          ) : (
            <div className="drop">
              <UploadSimple size={32} weight="duotone" />
              <p>Take a photo or upload your BOQ</p>
              <span>PNG, JPG or PDF, up to 10MB</span>
            </div>
          )}

          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={e => { const f = e.target.files?.[0]; if (f) chooseFile(f); e.target.value = ''; }} />
          <div className="upload-actions">
            <button type="button" onClick={() => cameraRef.current?.click()} disabled={stage === 'scanning'}><Camera size={16} /> Take photo</button>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={stage === 'scanning'}>
              <UploadSimple size={16} weight="bold" /> {file ? 'Choose another' : 'Choose file'}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void runScan()}
              disabled={!file || stage === 'scanning'}
            >
              {stage === 'scanning'
                ? <><BrickLoader /> Reading…</>
                : 'Scan document'}
            </button>
          </div>

          {/* No fabricated progress bar. The request takes as long as it takes,
              and inventing steps to fill the wait is what the page this replaces
              did instead of working. */}
          {stage === 'scanning' && (
            <p className="scanning-note" role="status">Reading the document. This usually takes a few seconds.</p>
          )}
        </section>
      )}

      {stage === 'review' && accountChanged && (
        <p className="notice" role="alert">
          Sign back in with the account that started this save to continue. <a href="/ai/boq-scanner">Start a new scan</a>
        </p>
      )}
      {stage === 'review' && !accountChanged && (
        <>
          <label className="name-field location-field"><span>Project location</span><input disabled={isSaving} value={projectLocation} onChange={e => setProjectLocation(e.target.value)} placeholder="e.g. Harare" /></label>
          <div className="summary">
            <label className="name-field">
              <span>Project name</span>
              <input
                disabled={isSaving}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Scanned BOQ"
              />
            </label>
            <div className="stats">
              <span><strong>{items.length}</strong> items</span>
              {unpriced < items.length && (
                <span aria-live="polite">Priced subtotal <strong>{formatSubtotal(subtotal)}</strong></span>
              )}
              {needsReview > 0 && (
                <span className="warn"><Warning size={14} weight="fill" /> {needsReview} to check</span>
              )}
            </div>
          </div>

          {items.some(item => item.originalUnitPrice !== null) && (
            <div className="notice">
              <strong>Scan · {currencyDescription(currency)}</strong>
              <p>Enter rates in USD or confirm the currency below. We don’t convert prices.</p>
              <label className="confirm">
                <input type="checkbox" checked={currency.useScannedUsd} disabled={isSaving}
                  onChange={e => setCurrency({ ...currency, useScannedUsd: e.target.checked })} />
                {currency.label === 'USD' && !currency.uncertain
                  ? 'Use scanned rates as USD'
                  : 'I confirm the scanned rates are in USD'}
              </label>
            </div>
          )}
          {unpriced > 0 && (
            <p className="notice" role="status">
              {unpriced} unpriced {unpriced === 1 ? 'item' : 'items'}. Only quantities will be saved for these rows.
            </p>
          )}

          <div className={previewUrl ? 'review with-source' : 'review'} inert={isSaving}>
            {/* The source stays on screen. Checking a flagged line against the
                paper is the whole review, and hiding the image would mean
                trusting the transcription blind. */}
            {previewUrl && (file?.type === 'application/pdf' ? <PdfViewer source={file} title="Scanned PDF reference" height="70vh" /> :
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={previewUrl} alt="The scanned document" className="source" />
            )}

            <div className="rows">
              {items.map((item, index) => (
                <div key={index} className={`row${item.confidence < REVIEW_THRESHOLD ? ' flagged' : ''}`}>
                  <input
                    className="desc"
                    value={item.description}
                    onChange={(e) => updateItem(index, { description: e.target.value })}
                    aria-label={`Description for line ${index + 1}`}
                  />
                  <input
                    className="num"
                    type="number" min="0" step="any"
                    value={item.quantity}
                    onChange={(e) => updateItem(index, { quantity: Number(e.target.value) || 0 })}
                    aria-label={`Quantity for ${item.description}`}
                  />
                  <input
                    className="unit"
                    value={item.unit}
                    onChange={(e) => updateItem(index, { unit: e.target.value })}
                    aria-label={`Unit for ${item.description}`}
                  />
                  <input
                    className="num"
                    type="number" min="0" step="any"
                    value={item.enteredUsd ?? usdRate(item, currency) ?? ''}
                    placeholder="USD"
                    onChange={(e) => updateItem(index, {
                      enteredUsd: e.target.value === '' ? null : Number(e.target.value),
                    })}
                    aria-label={`Unit price in USD for ${item.description}`}
                  />
                  <button
                    type="button"
                    className="remove"
                    aria-label={`Remove ${item.description}`}
                    onClick={() => setItems((c) => c.filter((_, i) => i !== index))}
                  >
                    <Trash size={15} />
                  </button>
                  <p className="rate-note">{rateDescription(item, currency)}</p>
                  {item.note && <p className="row-note">{item.note}</p>}
                </div>
              ))}
            </div>
          </div>

          {saveWarning && (
            <p className="notice" role="alert">
              {saveWarning} {attempt && <Link href="/projects" target="_blank" rel="noopener">Check Projects</Link>}
            </p>
          )}
          <div className="save-row">
            <button type="button" disabled={isSaving} onClick={startOver}>
              Start over
            </button>
            <button
              type="button"
              className="primary"
              onClick={handleSave}
              disabled={isLoading || isSaving || items.length === 0}
            >
              {isSaving
                ? <><CircleNotch size={16} weight="bold" className="spin" /> Saving…</>
                : <><FloppyDisk size={16} weight="bold" /> {attempt ? 'Retry save' : 'Save as project'}</>}
            </button>
          </div>
        </>
      )}

      <style jsx>{`
        .location-field { margin: 18px 0; }
        .wrap { max-width: 1100px; margin: 0 auto; padding: 32px 24px; }
        .crumb {
          min-height: 44px;
          display: inline-flex; align-items: center; gap: 6px; margin-bottom: 20px;
          font-size: 0.875rem; font-weight: 500; color: var(--color-text-secondary); text-decoration: none;
        }
        .head { margin-bottom: 24px; }
        .head h1 { font-size: 1.6rem; font-weight: 700; color: var(--color-text); margin: 0 0 6px; }
        .head p { font-size: 0.95rem; color: var(--color-text-secondary); margin: 0; max-width: 60ch; }

        .upload-card {
          border: 1px solid var(--color-border); border-radius: 12px;
          background: var(--color-surface); padding: 24px;
        }
        .drop {
          display: grid; place-items: center; gap: 6px; padding: 44px 20px;
          border: 2px dashed var(--color-border); border-radius: 10px;
          color: var(--color-text-secondary); text-align: center;
        }
        .drop p { margin: 0; font-weight: 600; color: var(--color-text); }
        .drop span { font-size: 0.8rem; }
        .preview, .source { max-width: 100%; border-radius: 10px; border: 1px solid var(--color-border); }
        .file-name { font-weight: 600; color: var(--color-text); }
        .upload-actions { display: flex; gap: 8px; margin-top: 16px; flex-wrap: wrap; }
        .scanning-note { margin: 12px 0 0; font-size: 0.85rem; color: var(--color-text-secondary); }

        button {
          display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          padding: 10px 16px; border-radius: 8px; cursor: pointer; font-size: 0.875rem; font-weight: 600;
          border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text);
        }
        button.primary { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
        button:disabled { opacity: 0.55; cursor: default; }
        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }

        .summary {
          display: flex; align-items: flex-end; justify-content: space-between;
          gap: 16px; flex-wrap: wrap; margin-bottom: 12px;
        }
        .name-field { display: grid; gap: 4px; font-size: 0.8rem; font-weight: 600; color: var(--color-text-secondary); }
        .name-field input {
          padding: 9px 11px; border: 1px solid var(--color-border); border-radius: 8px;
          background: var(--color-surface); color: var(--color-text); min-width: 240px;
          font-size: max(0.9rem, 16px);
        }
        .stats { display: flex; flex-wrap: wrap; gap: 16px; font-size: 0.9rem; color: var(--color-text-secondary); }
        .stats strong { color: var(--color-text); }
        .stats .warn { display: inline-flex; align-items: center; gap: 5px; color: var(--color-warning); font-weight: 600; }
        .notice a, .notice :global(a) { display: inline-flex; align-items: center; min-height: 44px; color: #1d4ed8; }
        .notice {
          overflow-wrap: anywhere;
          margin: 0 0 12px; padding: 10px 14px; border-radius: 8px;
          background: var(--color-background); color: var(--color-text-secondary); font-size: 0.85rem;
        }

        button, input:not([type=checkbox]) { min-height: 44px; }
        .confirm { display: flex; gap: 10px; align-items: center; min-height: 44px; cursor: pointer; font-weight: 600; color: var(--color-text); }
        .confirm input { width: 20px; height: 20px; accent-color: #1d4ed8; }
        .rate-note { grid-column: 1 / -1; margin: 0; font-size: 0.8125rem; color: var(--color-text-secondary); overflow-wrap: anywhere; }
        .stats, .rate-note, .num { font-variant-numeric: tabular-nums; }
        .review { display: grid; gap: 16px; }
        .rows { display: grid; gap: 6px; }
        .row {
          display: grid; grid-template-columns: 1fr 90px 90px 110px 44px; gap: 6px; align-items: center;
          padding: 6px; border-radius: 8px; border: 1px solid transparent;
        }
        .row.flagged { border-color: var(--color-warning); background: var(--color-warning-muted, var(--pw-fill-fffbeb)); }
        .row input {
          padding: 8px 10px; border: 1px solid var(--color-border); border-radius: 6px;
          background: var(--color-surface); color: var(--color-text); min-width: 0;
          /* iOS zooms the page when a focused input is under 16px. */
          font-size: max(0.85rem, 16px);
        }
        .row .remove { min-width: 44px; padding: 7px; border: none; background: none; color: var(--color-text-muted); }
@media (hover: hover) and (pointer: fine) {
    .row .remove:hover {     color: var(--color-error); }
}
        .row-note { grid-column: 1 / -1; margin: 2px 0 0; font-size: 0.75rem; color: var(--color-warning); overflow-wrap: anywhere; }

        .save-row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 20px; flex-wrap: wrap; }

        @media (min-width: 900px) {
          .review.with-source { grid-template-columns: 340px minmax(0, 1fr); align-items: start; }
          .source { position: sticky; top: 88px; }
        }
        @media (max-width: 640px) {
          .wrap { padding: 20px 16px; }
          /* Stacked: five columns across 360px gives every field about 60px,
             which is unusable for a description. */
          .row { grid-template-columns: 1fr 1fr; }
          .row .desc { grid-column: 1 / -1; }
          .row .remove { grid-column: 2; justify-self: end; }
          .save-row button, .upload-actions button { flex: 1; }
        }

        @media (prefers-reduced-motion: reduce) {
          .spin { animation: none; }
        }
            `}</style>
    </div>
  );
}

export default function BoqScannerPage() {
  // No ProtectedRoute: scanning a document is free to try, same as every
  // other estimate path in the app. Sign-in is required only inside
  // handleSave, at the moment it is actually needed.
  return (
    <MainLayout>
      <BoqScannerContent />
    </MainLayout>
  );
}
