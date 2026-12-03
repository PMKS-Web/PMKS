import { formatRowReading, readsAtTwoDecimals, widestReading } from './analysis-series';

/**
 * The room a graph row keeps for its number, so the small chart beside it
 * does not slide while the mechanism plays.
 */
describe('a graph row’s reading', () => {
  it('stays at two decimals through zero when the series reaches 0.005', () => {
    expect(readsAtTwoDecimals([0.41, 0.0036, -0.38])).toBe(true);
    expect(formatRowReading(0.0036, true)).toBe('0.00');
    expect(formatRowReading(-0.0036, true)).toBe('0.00');
    expect(formatRowReading(0.41, true)).toBe('0.41');
  });

  it('keeps small-value precision for a series that stays tiny', () => {
    expect(readsAtTwoDecimals([0.0012, -0.0036])).toBe(false);
    expect(formatRowReading(0.0036, false)).toBe('0.0036');
  });

  it('reserves the longest the series prints, at the row’s precision', () => {
    expect(widestReading([[0.12, 0.0042, 12.3]])).toBe('12.30');
    expect(widestReading([[0.0012, 0.0036]])).toBe('0.0012');
  });

  it('keeps room for a minus sign the longest value lacks', () => {
    expect(widestReading([[-0.1, 12.5]])).toBe('−12.50');
  });

  it('writes a pair the way the row does', () => {
    expect(
      widestReading([
        [0.65, -0.1],
        [12.5, 6.95],
      ])
    ).toBe('(−0.65, 12.50)');
  });

  it('skips samples the solve had nothing for', () => {
    expect(widestReading([[Number.NaN, 1.5]])).toBe('1.50');
    expect(widestReading([[Number.NaN]])).toBe('');
  });
});
