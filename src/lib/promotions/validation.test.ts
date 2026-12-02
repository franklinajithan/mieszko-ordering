import { describe, expect, it } from 'vitest';
import { parseOffer, validDate } from './validation';

describe('promotion offers', () => {
  it.each([
    ['£1.00', 1, 100, null],
    ['89p', 1, 89, null],
    ['2 FOR £1.00', 2, 100, null],
    ['3 FOR £5.00', 3, 500, null],
    ['£2.99 per KG', 1, 299, 'KG'],
  ] as const)('parses %s', (value, quantity, amountPence, unit) => {
    expect(parseOffer(value)).toMatchObject({ quantity, amountPence, unit });
  });

  it.each(['', '0p', '£0', '-1', '0 FOR £1', '2 FOR £1 per KG', '£0.999'])('rejects %s', value => {
    expect(parseOffer(value)).toBeNull();
  });

  it('validates real dates', () => {
    expect(validDate('2028-02-29')).toBe(true);
    expect(validDate('2026-02-29')).toBe(false);
    expect(validDate('0000-01-01')).toBe(false);
  });
});
