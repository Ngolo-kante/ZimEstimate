// Home allows nine digits before the decimal point. Solar and borehole
// share links store whole dollars only, up to $1,000,000.
const MAX_USD = 999_999_999.99;
const MAX_WHOLE_USD = 1_000_000;

type BudgetInput = { amount: number; error?: never } | { amount: null; error?: string };

/** Validate the entire USD entry before removing any currency or grouping marks. */
export function parseBudgetInput(raw: string, mode: 'cents' | 'whole' = 'cents'): BudgetInput {
  const text = raw.trim().replace(/[\u00a0\u202f]/g, ' ');
  if (!text) return { amount: null };

  const value = text.replace(/^(?:USD *\$?|US\$|\$)/i, '').replace(/USD$/i, '').trim();
  // Grouped dollars must use consistent groups of three. Never join arbitrary
  // digits, strip a sign, or round a third decimal place into the budget.
  // A trailing point ("500.") is someone on the way to typing cents.
  const plain = /^(?:\d+\.?|\d*\.\d{1,2})$/;
  const grouped = /^\d{1,3}([, ])\d{3}(?:\1\d{3})*(?:\.\d{0,2})?$/;
  if (!plain.test(value) && !grouped.test(value)) {
    const example = mode === 'whole' ? '$1,250' : '$1,250.50';
    return { amount: null, error: `Enter a positive USD amount, such as ${example}.` };
  }

  const amount = Number(value.replace(/[, ]/g, ''));
  if (amount <= 0) return { amount: null, error: 'Enter a budget greater than zero.' };
  const max = mode === 'whole' ? MAX_WHOLE_USD : MAX_USD;
  if (amount > max) {
    return { amount: null, error: `Enter a budget of $${max.toLocaleString('en-US')} or less.` };
  }
  if (mode === 'whole' && !Number.isInteger(amount)) {
    return { amount: null, error: 'Enter a whole dollar amount without cents.' };
  }
  return { amount };
}
