import { AngleUnit } from './unit-enums';

/**
 * The color of each analysis series, in one place.
 *
 * A graph, its legend and the collapsed header that previews its values all
 * have to agree about which color means X, so the answer lives beside the
 * model rather than inside whichever component happened to need it first.
 */
export const ANALYSIS_SERIES_COLORS = {
  X: '#313aa7',
  Y: '#ea2b29',
  // Gold, as near the brand's amber as a thin line on white can stand. The
  // brand's own #ffc107 (1.6:1) and the first series yellow (#fdb50e, 1.8:1)
  // all but vanished as a curve; #d97706 (3.2:1) was legible but read as
  // orange-brown beside the logo. This keeps the brand's hue at 2.6:1.
  Z: '#d19704',
} as const;

/**
 * A solved value as a reader should see it.
 *
 * Two decimals, which is what the readout row above every plot uses and what
 * the axes beside it are lettered in. The values themselves leave the solver at
 * full precision, so a label printing one straight ran to seventeen digits --
 * "2.6179937801901527" hanging off the plot beside a readout of "2.62" for the
 * same instant.
 *
 * Below the point where two decimals would round to nothing, two significant
 * figures instead, so a small reaction reads as small rather than as zero.
 */
export function formatAnalysisValue(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0.00';
  return Math.abs(value) < 0.005 ? Number(value.toPrecision(2)).toString() : value.toFixed(2);
}

/**
 * The same value, set for reading rather than for parsing.
 *
 * A typographic minus instead of a hyphen: the sign is the one thing about a
 * reading a reader must not miss, and a hyphen at eleven pixels is a speck.
 * The axes of the plot beside it are lettered the same way. Files keep the
 * hyphen, because a spreadsheet does not read a minus sign.
 */
export function formatReading(value: number): string {
  return formatAnalysisValue(value).replace('-', '\u2212');
}

/** Below this a reading prints more than two decimals, so as not to read as zero. */
const TWO_DECIMALS = 0.005;

/**
 * Whether a graph row prints this series at two decimals all through the cycle.
 *
 * A series that reaches 0.005 somewhere does. Passing through zero it would
 * otherwise read 0.41, then 0.0036, then 0.38: four digits for a frame, which
 * says nothing at a glance and made the row's number jump in width. A series
 * that stays tiny the whole way round keeps its small-value precision, because
 * there 0.00 would be all it ever said.
 */
export function readsAtTwoDecimals(values: number[]): boolean {
  return values.some((value) => Math.abs(value) >= TWO_DECIMALS);
}

/** A graph row's reading, at two decimals where `readsAtTwoDecimals` said so. */
export function formatRowReading(value: number, twoDecimals: boolean): string {
  return formatReading(twoDecimals && Math.abs(value) < TWO_DECIMALS ? 0 : value);
}

/**
 * The widest a row's reading gets over a cycle, written the way the row writes
 * it: one series alone, two as "(x, y)".
 *
 * The row keeps this much room for its number, so the small chart beside it
 * stays where it is while the reading plays. Without it the chart slid
 * sideways every time a minus sign came or went. Each series is taken at its
 * longest unsigned, with a minus sign in front if it is ever negative; the
 * digits are all one width, so the longest string is the widest one.
 */
export function widestReading(series: number[][]): string {
  const anyTwoDecimals = series.some(readsAtTwoDecimals);
  const widest = series.map((values) => {
    const twoDecimals = anyTwoDecimals || readsAtTwoDecimals(values);
    // The digits and the sign apart: −0.10 is no wider than 12.50, but a
    // series that reads both needs room for −12.50.
    let digits = '';
    let negative = false;
    for (const value of values) {
      if (!Number.isFinite(value)) continue;
      const text = formatRowReading(value, twoDecimals);
      const unsigned = text.replace('\u2212', '');
      negative ||= unsigned !== text;
      if (unsigned.length > digits.length) digits = unsigned;
    }
    return negative ? '\u2212' + digits : digits;
  });
  if (widest.length === 2) return `(${widest[0]}, ${widest[1]})`;
  return widest[0] ?? '';
}

/**
 * What an angular series has to be multiplied by to be in the unit it is labeled with.
 *
 * The solver does not hand these out in one unit. A link's angle is converted
 * to degrees as it is recorded; its angular velocity and acceleration are left
 * in radians, because that is what the equations are written in. So the panel
 * has always converted one or the other on its way to the screen, depending on
 * which unit the reader has chosen — and an export that skipped it wrote
 * radians per second under a head saying degrees per second.
 *
 * Stated once, here, because a graph and a file of the same series that
 * disagree are worse than either being wrong on its own.
 */
export function angularScale(mechProp: string, unit: AngleUnit): number {
  if (mechProp === 'Angular Link Pos') {
    return unit === AngleUnit.RADIAN ? Math.PI / 180 : 1;
  }
  if (mechProp === 'Angular Link Vel' || mechProp === 'Angular Link Acc') {
    return unit === AngleUnit.DEGREE ? 180 / Math.PI : 1;
  }
  return 1;
}
