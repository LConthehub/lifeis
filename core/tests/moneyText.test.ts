import { describe, expect, it } from 'vitest';
// @ts-ignore: a plain .js file with no type declarations
import { readMoney, centsOf } from '../../frontend/src/components/moneyText.js';

// The one reader behind every money box. It never guesses: an amount it cannot read for certain gets a message.
const cents = (text: string, options?: { allowNegative?: boolean }) => readMoney(text, options).cents as number | null;
const message = (text: string, options?: { allowNegative?: boolean }) => readMoney(text, options).message as string | null;

describe('reading money a person typed', () => {
  it.each([
    ['45', 4500], ['45.5', 4550], ['45.50', 4550], ['$45', 4500], ['$ 45.00', 4500], ['.5', 50], ['12.', 1200],
    ['1,234.50', 123450], ['1,200', 120000], ['1,234,567.89', 123456789], ['  7 ', 700], ['0.07', 7], ['0', 0],
  ])('%s is %s cents', (text, expected) => {
    expect(cents(text)).toBe(expected);
    expect(message(text)).toBeNull();
  });

  it('says nothing was typed with no number and no message', () => {
    expect(readMoney('')).toEqual({ cents: null, message: null, code: null });
    expect(readMoney('   ')).toEqual({ cents: null, message: null, code: null });
    expect(readMoney(null)).toEqual({ cents: null, message: null, code: null });
  });

  it('never drops a minus sign: it asks for the amount without one', () => {
    for (const text of ['-20', '-$20', '$-20', '(20)', '−20']) {
      expect(cents(text), text).toBeNull();
      expect(message(text), text).toMatch(/without a minus sign/);
    }
  });

  it('reads a minus as a refund where a box allows it', () => {
    for (const text of ['-20', '-$20', '$-20', '(20)']) expect(cents(text, { allowNegative: true }), text).toBe(-2000);
    expect(cents('-0', { allowNegative: true })).toBe(0);
    expect(cents('-3.49', { allowNegative: true })).toBe(-349);
  });

  it('never turns a comma decimal into dollars', () => {
    for (const text of ['3,49', '3,5', '12,5']) {
      expect(cents(text), text).toBeNull();
      expect(message(text), text).toMatch(/period for the cents/);
    }
  });

  it('refuses amounts it cannot read for certain, with a message', () => {
    for (const text of ['12abc', 'abc', '1.2.3', '1,23,456', '12,345,6', '1.234,50', '1,234,5', '.', ',', '$', '1 200', '20-', '12.345', '1e5']) {
      expect(cents(text), text).toBeNull();
      expect(message(text), text).toBeTruthy();
    }
    expect(message('12.345')).toMatch(/two digits/);
    expect(message('99999999999999999999')).toMatch(/too large/);
  });

  it('centsOf is the number alone, null when it cannot be read', () => {
    expect(centsOf('1,234.50')).toBe(123450);
    expect(centsOf('3,49')).toBeNull();
    expect(centsOf('')).toBeNull();
  });
});
