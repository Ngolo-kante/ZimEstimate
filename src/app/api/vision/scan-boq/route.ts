// ─── BOQ scan API ─────────────────────────────────────────────────────────────
// POST /api/vision/scan-boq
// Accepts a photo of a written bill of quantities and returns its line items.
//
// Shares the upload parser and file checks with /api/vision/analyze.

import { NextRequest, NextResponse } from 'next/server';
import { extractBoqFromImage } from '@/lib/vision/boq-scan';
import { enforceCsrf, enforceRateLimit } from '@/lib/server/security';
import { documentMatchesType, InvalidDocumentForm, MAX_DOCUMENT_BYTES, readDocumentForm } from '@/lib/server/documentUpload';

/* Room for the reader's two attempts (20 s, then 32 s). */
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    // Scanning is free to try. Rate-limit paid model calls before parsing uploads.
    const rateLimit = await enforceRateLimit(request, {
      keyPrefix: 'vision:scan-boq',
      limit: 10,
      windowMs: 60_000,
    });
    if (rateLimit) return rateLimit;

    const csrf = enforceCsrf(request);
    if (csrf) return csrf;

    if (!process.env.GOOGLE_GEMINI_API_KEY) {
      return NextResponse.json(
        { success: false, error: 'Scanning is not configured on this server.' },
        { status: 500 },
      );
    }

    const formData = await readDocumentForm(request, MAX_DOCUMENT_BYTES + 64 * 1024);
    const file = formData.get('file');

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      return NextResponse.json(
        { success: false, error: 'That file is over 10MB. Try a smaller photo.' },
        { status: 413 },
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    if (!documentMatchesType(arrayBuffer, file.type)) {
      return NextResponse.json({ success: false, error: 'Please upload a PNG, JPG, WEBP or PDF.' }, { status: 400 });
    }
    const base64 = Buffer.from(arrayBuffer).toString('base64');

    const result = await extractBoqFromImage(base64, file.type);

    // The unparsed model response can include text from the uploaded document.
    const { rawResponse, ...data } = result;
    void rawResponse;

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof InvalidDocumentForm) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('BOQ scan error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Could not read that document. Please try again.',
      },
      { status: 500 },
    );
  }
}
