import { flipSign } from './flip-sign';

describe('flipSign', () => {
  it('puts a minus on a positive number', () => {
    expect(flipSign('2.5')).toBe('-2.5');
  });

  it('takes the minus off a negative one', () => {
    expect(flipSign('-2.5')).toBe('2.5');
  });

  it('reads a typographic minus as a minus', () => {
    expect(flipSign('−3')).toBe('3');
  });

  it('starts an empty field with a minus', () => {
    expect(flipSign('')).toBe('-');
  });

  it('flips a value with leading space', () => {
    expect(flipSign('  4')).toBe('-4');
  });
});
