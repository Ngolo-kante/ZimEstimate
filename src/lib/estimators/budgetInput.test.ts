import { describe, expect, it } from 'vitest';
import { parseBudgetInput } from './budgetInput';

describe('USD budget input', () => {
  it.each([
    ['$500.25', 500.25],
    ['$1,250.50', 1250.5],
    ['  USD 1,234,567.89  ', 1234567.89],
    ['US$ 1 250.5', 1250.5],
    ['1\u00a0250.05 USD', 1250.05],
    ['usd $500', 500],
    ['.25', 0.25],
    ['0.01', 0.01],
    ['999,999,999.99', 999999999.99],
    // Mid-typing on the way to cents: no error flash.
    ['500.', 500],
    ['1,250.', 1250],
  ] as const)('reads %s without changing its value', (raw, amount) => {
    expect(parseBudgetInput(raw)).toEqual({ amount });
  });

  it.each(['', '   '])('allows a cleared field without a result or error', (raw) => {
    expect(parseBudgetInput(raw)).toEqual({ amount: null });
  });

  it.each([
    '-500', '$-500', '-$1,250.50', '−500', '($500)', '500-', '0', '$0.00',
    'USD', '$', '1,25', '1,250 000', '1 2', '1.250,50', '500.001',
    'about $500', '500 plus 25', '$500 $25', 'ZWG 500', '1e3', 'Infinity',
    '1,000,000,000', '9'.repeat(400),
  ])('rejects %s instead of extracting digits', (raw) => {
    expect(parseBudgetInput(raw)).toEqual({ amount: null, error: expect.any(String) });
  });

  it.each(['$1,250.50', '0.01', '500.25'])('asks for whole dollars for %s', (raw) => {
    const result = parseBudgetInput(raw, 'whole');
    expect(result.amount).toBeNull();
    expect(result.error).toMatch(/whole dollar/i);
  });

  it('keeps whole-dollar amounts within the solar and borehole link range', () => {
    expect(parseBudgetInput('$1,250.00', 'whole')).toEqual({ amount: 1250 });
    expect(parseBudgetInput('1,000,000', 'whole')).toEqual({ amount: 1000000 });
    expect(parseBudgetInput('1,000,001', 'whole').amount).toBeNull();
  });
});
