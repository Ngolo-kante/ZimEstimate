// ─── Reading a written BOQ ────────────────────────────────────────────────────
// Turns a photo of a bill of quantities — handwritten on site, or printed by a
// quantity surveyor — into line items the app can manage.
//
// Deliberately a different job from analyzeFloorPlan, which derives quantities
// the user does not have by measuring a drawing. Here the numbers already
// exist on the page; the model's job is to read them faithfully and not to
// improve them. That difference drives everything below: no inference, no
// filling gaps, and confidence reported per line so a smudged "40" can be
// checked against the paper the user is holding.
//
// Raw OCR would only get halfway. Tesseract or Cloud Vision return text and
// coordinates, leaving "40 bags cement @ $10" to be parsed into fields across
// every builder's handwriting and column layout. A vision model returns the
// fields directly, which is why this reuses the Gemini client already here
// rather than adding an OCR vendor.

import { positiveRate, scanCurrency } from '@/lib/quotes/scanCurrency';
import { generateWithFailover } from '@/lib/ai/gemini';

export interface ScannedBoqItem {
  /** Exactly as written on the page, before any catalogue matching. */
  description: string;
  quantity: number;
  unit: string;
  /** Printed rate, never converted. */
  originalUnitPrice: number | null;
  /** Populated only for an unambiguous USD document. */
  unitPriceUsd: number | null;
  /** 0–100. Low means the text was unclear, not that the number is wrong. */
  confidence: number;
  /** What made it uncertain, for the reviewer: "smudged", "unit ambiguous". */
  note?: string;
}

export interface ScannedBoq {
  /** Whatever the document calls itself, if anything. */
  title: string | null;
  /** Present on supplier quotes, usually absent on a builder's BOQ. */
  supplierName: string | null;
  documentDate: string | null;
  currency: 'USD' | 'ZWG' | null;
  currencyLabel?: string | null;
  currencyUncertain?: boolean;
  items: ScannedBoqItem[];
  /** Mean of the line confidences — a document-level "how much to trust this". */
  confidence: number;
  /** Set when the image could be read but holds no BOQ at all. */
  notABoq: boolean;
}

const BOQ_SCAN_PROMPT = `You are reading a construction Bill of Quantities from Zimbabwe. It may be handwritten on site, or printed by a quantity surveyor or supplier.

Transcribe what is on the page. Do NOT estimate, infer, correct, or complete anything. If a figure is unreadable, say so with low confidence rather than guessing a plausible number. A wrong number that looks confident is far worse than an honest "unclear" — the person reading your output is holding the original and can fix it in seconds.

Return ONLY valid JSON. No markdown, no code fences, no explanation.

{
  "title": "what the document calls itself, or null",
  "supplierName": "supplier or company name if this is a quote, else null",
  "documentDate": "YYYY-MM-DD if a date is shown, else null",
  "currency": "USD", "ZWG", another printed currency label or null,
  "currencyUncertain": false,
  "notABoq": false,
  "items": [
    {
      "description": "the material or work item exactly as written",
      "quantity": 40,
      "unit": "bags",
      "unitPrice": 10.50,
      "confidence": 95,
      "note": "only when something is unclear"
    }
  ]
}

Rules:
- Keep the wording as written. "Cement 32.5N" stays "Cement 32.5N"; do not normalise it to a catalogue name.
- Copy each printed unitPrice unchanged, in the document's own currency. Never convert. Use null for missing rates.
- Use USD only for explicit US dollars, ZWG for Zimbabwe Gold, and null for a missing currency. A bare $ does not establish USD.
- Set currencyUncertain to true for an unclear, conflicting or mixed label. Keep the label as read, without guessing.
- Units stay as written: bags, cubes, m2, m3, each, pockets, tonnes, rolls, sheets.
- Ignore subtotal, VAT and grand total rows. Those are computed, not line items.
- confidence is about legibility, not correctness: 95+ for clear print, 70–90 for clear handwriting, below 60 for anything smudged, crossed out, or ambiguous.
- If the image contains no bill of quantities at all — a photo of a wall, a receipt for lunch, a blank page — set notABoq to true and return an empty items array.`;

/** Strips the code fences the model adds despite being asked not to. */
function parseJson(text: string): unknown {
  let cleaned = text.trim();
  if (cleaned.startsWith('```json')) cleaned = cleaned.slice(7);
  else if (cleaned.startsWith('```')) cleaned = cleaned.slice(3);
  if (cleaned.endsWith('```')) cleaned = cleaned.slice(0, -3);
  return JSON.parse(cleaned.trim());
}

const asNumber = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(value.replace(/[^0-9.-]/g, '')) : Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Normalised, and defended against a model that returns something unexpected.
 *
 * A row with no description or no quantity is dropped rather than shown as a
 * blank line the user has to work out how to fix.
 */
export function normaliseScannedBoq(raw: unknown): ScannedBoq {
  const r = (raw ?? {}) as Record<string, unknown>;
  const currency = r.currency === 'ZWG' ? 'ZWG' : r.currency === 'USD' ? 'USD' : null;
  const rawItems = Array.isArray(r.items) ? r.items : [];
  // A local marker in a price string contradicts a document tagged USD.
  let label = typeof r.currency === 'string' ? r.currency : null;
  if (currency === 'USD') {
    for (const item of rawItems) {
      const price = item?.unitPrice ?? item?.unitPriceUsd;
      const local = typeof price === 'string' && price.match(/ZWG|ZiG|ZWL/i);
      if (local) {
        label = `USD / ${local[0]}`;
        break;
      }
    }
  }
  const tag = scanCurrency({ currency, currencyLabel: label, currencyUncertain: r.currencyUncertain });

  const items: ScannedBoqItem[] = rawItems
    .map((entry): ScannedBoqItem | null => {
      const item = (entry ?? {}) as Record<string, unknown>;
      const description = typeof item.description === 'string' ? item.description.trim() : '';
      const quantity = asNumber(item.quantity);
      if (!description || quantity === null || quantity <= 0) return null;

      const rawPrice = 'unitPrice' in item ? item.unitPrice : item.unitPriceUsd;
      const price = positiveRate(typeof rawPrice === 'string' ? asNumber(rawPrice) : rawPrice);
      const confidence = asNumber(item.confidence);

      return {
        description,
        quantity,
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'each',
        originalUnitPrice: price,
        unitPriceUsd: tag.useScannedUsd ? price : null,
        // Unstated confidence is treated as needing review, not as certainty.
        confidence: confidence === null ? 50 : Math.max(0, Math.min(100, confidence)),
        note: typeof item.note === 'string' && item.note.trim() ? item.note.trim() : undefined,
      };
    })
    .filter((item): item is ScannedBoqItem => item !== null);

  return {
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : null,
    supplierName: typeof r.supplierName === 'string' && r.supplierName.trim() ? r.supplierName.trim() : null,
    documentDate: typeof r.documentDate === 'string' && r.documentDate.trim() ? r.documentDate.trim() : null,
    currency,
    currencyLabel: tag.label,
    currencyUncertain: tag.uncertain,
    items,
    // Averaged over the lines rather than taken from the model, so the
    // document-level figure cannot disagree with the rows beneath it.
    confidence: items.length
      ? Math.round(items.reduce((sum, i) => sum + i.confidence, 0) / items.length)
      : 0,
    // Trust the flag, but an empty result means the same thing in practice.
    notABoq: r.notABoq === true || items.length === 0,
  };
}

/**
 * Moves to the next model only on failures that mean "ask again" — busy,
 * rate-limited or timed out. Everything else (a bad key, a dead model name,
 * an unreadable file) is permanent, and retrying it just makes the user wait
 * longer for the same error.
 */
async function generateWithRetry(
  imageBase64: string,
  mimeType: string,
): Promise<string> {
  /* Through the shared caller: a busy, rate-limited or slow model moves on
     to the next and round again while time allows; a bad key or an
     unreadable file stops at once (lib/ai/gemini.ts). 52 s fits the
     route's 60-second limit. */
  const { text } = await generateWithFailover({
    parts: [{ text: BOQ_SCAN_PROMPT }, { inlineData: { mimeType, data: imageBase64 } }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 8192 },
    deadlineMs: 52_000,
  });
  return text;
}

export async function extractBoqFromImage(
  imageBase64: string,
  mimeType: string,
): Promise<ScannedBoq> {
  const text = await generateWithRetry(imageBase64, mimeType);

  try {
    return normaliseScannedBoq(parseJson(text));
  } catch {
    // Returned as an empty, honest result rather than thrown. The caller shows
    // "we could not read this" and keeps the upload, which is more useful than
    // a stack trace and a lost file.
    console.error('Failed to parse BOQ scan response.');
    return {
      title: null,
      supplierName: null,
      documentDate: null,
      currency: null,
      items: [],
      confidence: 0,
      notABoq: true,
    };
  }
}
