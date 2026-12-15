/** Additional savings are hypothetical. They never change the project budget. */
export function savingsGap(gapUsd: number, input: string): number | null {
  const amount = Number(input);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.max(0, gapUsd - amount);
}
