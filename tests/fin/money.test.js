import { describe, it, expect } from 'vitest';
import { parseAmount, toGelMinor, formatMinor, CURRENCIES } from '../../src/fin/money.js';

describe('parseAmount', () => {
  it('accepts Georgian and English styles', () => {
    expect(parseAmount('1 234,50')).toBe(123450);
    expect(parseAmount('1,234.50')).toBe(123450);
    expect(parseAmount('1234.5')).toBe(123450);
    expect(parseAmount('1234')).toBe(123400);
    expect(parseAmount(12.34)).toBe(1234);
    expect(parseAmount('12,345')).toBe(1234500);
    expect(parseAmount('12,34')).toBe(1234);
    expect(parseAmount('1.234,56')).toBe(123456);
  });
  it('rejects garbage and negatives', () => {
    for (const b of ['', 'abc', '-5', '1.2.3', '1,2,3.4.5', '12.345', null, undefined, NaN, -1]) expect(parseAmount(b)).toBeNull();
  });
});

describe('toGelMinor', () => {
  it('converts with integer rounding', () => {
    expect(toGelMinor(10000, 2_700_000)).toBe(27000);
    expect(toGelMinor(1, 2_650_000)).toBe(3);
    expect(toGelMinor(100000000000, 3_123_456)).toBe(312345600000);
    expect(toGelMinor(5, 1_000_000)).toBe(5);
  });
});

it('formatMinor and CURRENCIES', () => {
  expect(formatMinor(123450)).toBe('1234.50');
  expect(formatMinor(5)).toBe('0.05');
  expect(CURRENCIES).toEqual(['GEL', 'USD', 'EUR', 'CNY']);
});

describe('parseAmount cap', () => {
  it('rejects absurd amounts', () => {
    expect(parseAmount('10000000000')).toBe(1e12);
    expect(parseAmount('10000000001')).toBeNull();
    expect(parseAmount(1e15)).toBeNull();
  });
});
