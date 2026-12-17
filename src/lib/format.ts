const quantityFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const usdFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Unit prices under a dollar (a brick at $0.085) keep up to four decimals: rounding
// them to cents misstates the line by thousands once multiplied by 1,250,000 bricks.
const centsUsdFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const unitRateFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 8 });
const wholeUsdFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export function formatQuantity(n: number | null | undefined, unit?: string): string {
    if (n == null || !Number.isFinite(n)) return '—';
    return quantityFormatter.format(n) + (unit ? ` ${unit}` : '');
}

export function formatUsd(n: number | null | undefined, opts?: { wholeDollars?: boolean; compact?: boolean }): string {
    if (n == null || !Number.isFinite(n)) return '—';
    if (opts?.compact && Math.abs(n) >= 1_000_000) return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(n);
    if (opts?.wholeDollars) return wholeUsdFormatter.format(n);
    return (n !== 0 && Math.abs(n) < 1 ? centsUsdFormatter : usdFormatter).format(n);
}

export function formatUsdRate(rate: number): string {
    return Number.isFinite(rate) ? unitRateFormatter.format(rate) : '—';
}

// Remove floating-point noise before displaying cents. For example, $59.90
// plus 5% markup gives 62.894999999999996 in JS, which should read $62.90.
export function formatUsdAmount(value: number, omitWholeCents = false): string {
    if (!Number.isFinite(value)) return '—';
    const amount = Number(value.toFixed(8));
    return (omitWholeCents && Number.isInteger(amount) ? wholeUsdFormatter : usdFormatter).format(amount);
}

// Keep fractional cents visible only when rounding each part independently
// would make the breakdown disagree with the total. Never adjust a saved price.
export function usdPartFormatter(parts: number[], total: number, omitWholeCents = false) {
    const cents = (value: number) => Math.round(Number((value * 100).toFixed(6)));
    const showFractions = parts.reduce((sum, part) => sum + cents(part), 0) !== cents(total);
    return (value: number) => showFractions ? formatUsdRate(value) : formatUsdAmount(value, omitWholeCents);
}

/** Keep both ends (including the extension) readable within a character limit. */
export function truncateMiddle(name: string, max: number): string {
    if (name.length <= max) return name;
    if (max <= 1) return max > 0 ? '…' : '';
    const tail = Math.floor((max - 1) / 2);
    return `${name.slice(0, max - 1 - tail)}…${name.slice(-tail || name.length)}`;
}
