import { describe, expect, it } from 'vitest';
import { kind, measureText, sameAmount, starterMeasures, withStarters } from '../src/foodMeasures.ts';

const near = (value: number | undefined, wanted: number, by = 0.02) => expect(Math.abs((value ?? NaN) - wanted)).toBeLessThan(wanted * by);

describe('how amounts of one food compare', () => {
  it('compares units of one kind with no help, and exactly', () => {
    expect(sameAmount(16, 'oz', 'lb')).toEqual({ quantity: 1, about: false });
  });

  it('does not compare cups with pounds for a food it knows nothing about', () => {
    expect(sameAmount(2, 'cup', 'lb', starterMeasures('ricotta'))).toBeNull();
    expect(starterMeasures('ricotta')).toEqual([]);
  });

  it('knows about what a cup of flour weighs', () => {
    const flour = starterMeasures('all-purpose flour');
    const cups = sameAmount(2, 'cup', 'g', flour);
    near(cups?.quantity, 240);
    expect(cups?.about).toBe(true);
    near(sameAmount(5, 'lb', 'cup', flour)?.quantity, 18.9);
  });

  it('knows a stick of butter is about 8 tablespoons', () => {
    near(sameAmount(1, 'stick', 'tbsp', starterMeasures('butter'))?.quantity, 8, 0.05);
  });

  it('knows a dozen of anything is 12, exactly', () => {
    expect(sameAmount(2, 'dozen', null, withStarters('eggs', []))).toEqual({ quantity: 24, about: false });
  });

  it('goes from a head of garlic to cloves', () => {
    expect(sameAmount(1, 'head', 'clove', starterMeasures('garlic'))?.quantity).toBe(10);
  });

  it('goes from onions by the piece to pounds and to cups', () => {
    const onion = starterMeasures('onions');
    near(sameAmount(3, null, 'lb', onion)?.quantity, 0.99, 0.05);
    expect(sameAmount(1, null, 'cup', onion)?.about).toBe(true);
  });

  it("puts the person's own number before the starter one", () => {
    const own = withStarters('flour', [{ unit: 'cup', quantity: 130, equals_unit: 'g' }]);
    near(sameAmount(1, 'cup', 'g', own)?.quantity, 130, 0.001);
  });

  it('treats one bottle and two bottles as the same kind', () => {
    expect(kind('bottles')).toBe(kind('bottle'));
    expect(sameAmount(2, 'bottles', 'bottle')?.quantity).toBe(2);
  });

  it('says a measure in plain words', () => {
    expect(measureText({ unit: 'cup', quantity: 120, equals_unit: 'g' })).toBe('1 cup is about 120 g');
    expect(measureText({ unit: 'dozen', quantity: 12, equals_unit: null, exact: true })).toBe('1 dozen is 12');
  });
});
