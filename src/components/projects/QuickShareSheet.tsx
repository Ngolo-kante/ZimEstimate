'use client';

// Share a copy of a quick estimate — the same sheet as a full project (see
// ShareSheet), plus the view-only link quick estimates already had
// (/estimate/<token>, migration 053).

import { useCallback, useEffect, useMemo, useState } from 'react';
import ShareSheet from '@/components/share/ShareSheet';
import { useToast } from '@/components/ui/Toast';
import { getQuickBOQ, startSharingQuickBOQ } from '@/lib/services/quickBoq';
import { loadPdfExport, PDF_LOAD_ERROR } from '@/lib/loadPdfExport';
import { quickShareSummary } from '@/lib/projects/shareSummary';
import { sharedQuickQuote } from '@/lib/quick-projects/savedEstimate';
import { getBrowserSiteUrl } from '@/lib/siteUrl';
import type { QuickBOQ } from '@/lib/quick-projects/engine/types';

interface QuickShareSheetProps {
  isOpen: boolean;
  onClose: () => void;
  quickId: string;
  name: string;
  typeLabel: string;
}

export default function QuickShareSheet({ isOpen, onClose, quickId, name, typeLabel }: QuickShareSheetProps) {
  const { error: showError } = useToast();
  const [boq, setBoq] = useState<QuickBOQ | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void getQuickBOQ(quickId).then(({ boq: loaded }) => { if (!cancelled) setBoq(loaded); });
    return () => { cancelled = true; };
  }, [isOpen, quickId]);

  const quote = useMemo(() => boq ? sharedQuickQuote(boq) : null, [boq]);
  const location = typeof boq?.answers?.project_location === 'string' ? boq.answers.project_location : null;
  const summary = useMemo(() => quote
    ? quickShareSummary({ name, location }, quote, getBrowserSiteUrl())
    : null, [quote, name, location]);

  const source = useMemo(() => (boq ? { name, typeLabel, location, boqItems: boq.boqItems, labor: boq.labor, markupPct: boq.markupPct } : null), [boq, name, typeLabel, location]);

  const buildPdf = useCallback(async () => {
    const pdf = await loadPdfExport('saved_estimate');
    return pdf && source ? pdf.getQuickEstimatePDFBlob(source) : null;
  }, [source]);

  const downloadPdf = useCallback(async () => {
    const pdf = await loadPdfExport('saved_estimate');
    if (!pdf || !source) { showError(PDF_LOAD_ERROR); return; }
    const { error } = pdf.downloadQuickEstimatePDF(source);
    if (error) showError(error);
  }, [source, showError]);

  const getLink = useCallback(async () => {
    const { token } = await startSharingQuickBOQ(quickId);
    return token ? `${window.location.origin}/estimate/${token}` : null;
  }, [quickId]);

  return (
    <ShareSheet
      isOpen={isOpen}
      onClose={onClose}
      name={name}
      summary={summary}
      hasItems={Boolean(quote && (quote.items.length || quote.labour))}
      buildPdf={buildPdf}
      downloadPdf={downloadPdf}
      getLink={getLink}
    />
  );
}
