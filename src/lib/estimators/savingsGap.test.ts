import { expect, it } from 'vitest';
import { savingsGap } from './savingsGap';

it.each([
  ['', 100], ['0', 100], ['25.5', 74.5], ['100', 0], ['105', 0],
  ['-1', null], ['invalid', null], ['Infinity', null],
] as const)('calculates a $100 shortfall with savings of "%s"', (input, expected) => {
  expect(savingsGap(100, input)).toBe(expected);
});
