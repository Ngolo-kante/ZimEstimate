import type { QuoteLine } from './marketCheck';
import type { ScannedBoqItem } from '../vision/boq-scan';

interface CurrencyTag {
  currency?: string | null;
  currencyLabel?: string | null;
  currencyUncertain?: unknown;
}

export function scanCurrency(tag: CurrencyTag) {
  const label = tag.currencyLabel ?? tag.currency;
  const uncertain = (tag.currencyUncertain !== undefined && tag.currencyUncertain !== false)
    || label !== tag.currency
    || (label != null && label !== 'USD' && label !== 'ZWG');
  return {
    label: typeof label === 'string' && label.trim() ? label.trim() : null,
    uncertain,
    useScannedUsd: tag.currency === 'USD' && !uncertain,
  };
}

export type ScanCurrency = ReturnType<typeof scanCurrency>;

export function currencyDescription({ label, uncertain }: ScanCurrency) {
  return label ? label + (uncertain ? ' (uncertain)' : '') : 'Currency unknown';
}

export function positiveRate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

// A blank edit is intentional. Only untouched rows follow the currency checkbox.
export interface ReviewItem extends Omit<ScannedBoqItem, 'unitPriceUsd'> {
  enteredUsd?: number | null;
}

type StoredItem = Omit<ReviewItem, 'originalUnitPrice'> & {
  originalUnitPrice?: number | null;
  unitPriceUsd?: number | null;
};

export function reviewItems(items: StoredItem[]): ReviewItem[] {
  return items.map(({ description, quantity, unit, confidence, note, originalUnitPrice, unitPriceUsd }) => ({
    description, quantity, unit, confidence, note,
    // Earlier API responses and drafts put the printed number in a USD field.
    originalUnitPrice: positiveRate(originalUnitPrice === undefined ? unitPriceUsd : originalUnitPrice),
  }));
}

export function usdRate(item: ReviewItem, currency: ScanCurrency) {
  if (item.enteredUsd !== undefined) return positiveRate(item.enteredUsd);
  return currency.useScannedUsd ? item.originalUnitPrice : null;
}

export function rateDescription(item: ReviewItem, currency: ScanCurrency) {
  const original = item.originalUnitPrice === null
    ? ''
    : `Scanned · ${currencyDescription(currency)} ${item.originalUnitPrice} each. `;
  const rate = usdRate(item, currency);
  return original + (rate === null ? 'Unpriced · Add from your quote' : `USD rate · ${rate}`);
}

export function formatSubtotal(subtotal: number) {
  return 'USD ' + subtotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function priceSummary(items: ReviewItem[], currency: ScanCurrency) {
  let subtotal = 0;
  let unpriced = 0;
  for (const item of items) {
    const rate = usdRate(item, currency);
    if (rate === null) unpriced++;
    else subtotal += item.quantity * rate;
  }
  return { subtotal, unpriced };
}

export function quoteLines(items: ReviewItem[], currency: ScanCurrency): QuoteLine[] {
  return items.map(item => ({
    description: item.description,
    quantity: item.quantity,
    unit: item.unit,
    unitPriceUsd: usdRate(item, currency),
  }));
}

export function projectItems(items: ReviewItem[], currency: ScanCurrency) {
  return items.map((item, index) => {
    const rate = usdRate(item, currency);
    const slug = item.description.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || 'item';
    return {
      material_id: `scanned:${slug}`,
      material_name: item.description,
      category: 'scanned',
      quantity: item.quantity,
      unit: item.unit,
      // The project schema uses zero for an unpriced row.
      unit_price_usd: rate ?? 0,
      unit_price_zwg: 0,
      notes: rate === null ? [item.note, 'Add from your quote'].filter(Boolean).join(' · ') : item.note,
      sort_order: index,
    };
  });
}

export function restoreScanRates(draft: {
  currency?: ScanCurrency;
  items: StoredItem[];
}) {
  const { currency, items } = draft;
  const rows = reviewItems(items);
  // A legacy draft has no record of what the user approved. Show its figures
  // for review, even if it used to be queued for automatic saving.
  if (!currency || items.some(item => item.originalUnitPrice === undefined) ||
      !Object.hasOwn(currency, 'label') ||
      (currency.label !== null && typeof currency.label !== 'string') ||
      typeof currency.uncertain !== 'boolean' || typeof currency.useScannedUsd !== 'boolean') {
    return { currency: scanCurrency({}), items: rows, resume: false };
  }
  rows.forEach((row, i) => {
    if (items[i].enteredUsd !== undefined) row.enteredUsd = positiveRate(items[i].enteredUsd);
  });
  return { currency, items: rows, resume: true };
}
