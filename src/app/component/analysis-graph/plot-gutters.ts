import { ApexGrid, ApexYAxis } from 'apexcharts';

/**
 * How much room the analysis plot gives its axis labels, worked out from the
 * labels themselves rather than left to ApexCharts.
 *
 * Left to Apex, a plot whose ticks read "0" to "6" sat 37px in from the card's
 * edge. Apex sizes the y axis as `max(labels.minWidth, widest label) + 10`, plus
 * 5 more it keeps for a title even when there is none; measures that widest
 * label by *character count*, padding a one-character label to "6.0" before it
 * measures; and then right-aligns the labels against the plot, so every pixel
 * of that slack lands on the left, between the card's edge and the numbers. A
 * `minWidth` that kept wide force ticks clear of the frame made it worse for
 * every short one. On top of that the axis line sat 3px inside the plot, beside
 * the first vertical gridline -- two lines a hair apart -- and the dot that
 * marks t = 0 sat on neither.
 *
 * Apex's own arithmetic is fixed but simple, and it honors one thing exactly:
 * the y axis is never wider than the sum of `labels.maxWidth`, nor narrower
 * than the sum of `labels.minWidth`. So the gutter is measured here, both
 * limits are set to it, and the two offsets are chosen so the widest label's
 * left edge is the card's edge, the labels end `TICK_GAP` short of the plot, and
 * the axis line is the plot's own left edge. The arithmetic below is Apex
 * 5.15's (`YAxis.setYAxisXPosition`, `drawYaxis`, `addAxisBorder`); a spec pins
 * the result, and `e2e/analysis-graph-gutters.mjs` measures it in a browser.
 */

/** The axis labels' lettering, which the measurement has to match exactly. */
export const AXIS_FONT = {
  family: 'Helvetica, Arial, sans-serif',
  size: 11,
  weight: 500,
} as const;

/**
 * Between the widest tick label and the plot's left edge.
 *
 * The dot that marks a curve at t = 0 sits centered on that edge, and Apex's
 * hover marker there is 5px in radius: 9px keeps 4px of air between it and a
 * label, which is also about what a reader's eye wants between a number and the
 * line it is read against.
 */
export const TICK_GAP = 9;

/**
 * Past the plot's right edge: the hover marker at the end of the cycle is 5px
 * in radius, and the row's own padding holds the last pixel of it.
 */
export const END_GAP = 6;

/** Apex 5.15 puts a left axis's group this far left of the plot... */
const APEX_AXIS_GROUP_SHIFT = 18;
/** ...and draws the axis line this far right of that group's origin. */
const APEX_AXIS_LINE_X = 31;

/**
 * Glyph advances of Helvetica and Arial, in ems -- the fallback where there is
 * no canvas to measure with (a unit test). The browser's own measurement agrees
 * with these to a hundredth of a pixel for the characters a tick can hold.
 */
const ADVANCE: Record<string, number> = {
  '.': 0.278,
  '-': 0.333,
  '−': 0.584,
  '+': 0.584,
  e: 0.556,
};
const DIGIT_ADVANCE = 0.556;

/**
 * The least room the labels are given, whatever they read: as wide as "−2.5".
 *
 * A panel stacks several plots, and each one measured to its own labels began
 * at its own x -- Position's ticks reading "−2.5" pushed that plot in further
 * than Velocity's "6" did under it, so three curves of one joint over one cycle
 * did not share a left edge. Most labels are that wide or narrower, so a floor
 * there lines the plots up; a wider label ("−200") still gets its own room.
 */
export const MIN_LABEL_ROOM = 22;

let context: CanvasRenderingContext2D | null | undefined;

/** A canvas to measure with, or none where the environment cannot draw. */
function measuringContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  context = null;
  // jsdom has a canvas element without a renderer, and says so on the console
  // for every attempt; only a real browser is asked.
  const jsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  if (typeof document === 'undefined' || jsdom) return context;
  try {
    context = document.createElement('canvas').getContext('2d');
    if (context) context.font = `${AXIS_FONT.weight} ${AXIS_FONT.size}px ${AXIS_FONT.family}`;
  } catch {
    context = null;
  }
  return context;
}

/** How wide one axis label draws, in CSS pixels. */
export function labelWidth(text: string): number {
  const canvas = measuringContext();
  if (canvas) return canvas.measureText(text).width;
  let ems = 0;
  for (const glyph of text) ems += ADVANCE[glyph] ?? DIGIT_ADVANCE;
  return ems * AXIS_FONT.size;
}

/** The widest of a set of labels, rounded up to a whole pixel. */
export function widestLabel(labels: string[]): number {
  return Math.ceil(Math.max(0, ...labels.map(labelWidth)));
}

/**
 * The y axis's own settings for a set of tick labels: a gutter exactly as wide
 * as the widest label plus `TICK_GAP`, the labels right-aligned to end `TICK_GAP`
 * short of the plot, and the axis line on the plot's left edge.
 *
 * Needs the grid's left padding to be zero, which `plotPadding` gives it: Apex
 * measures the axis's position before it adds that padding to the plot's.
 */
export function yAxisGutter(labels: string[]): Pick<ApexYAxis, 'labels' | 'axisBorder'> {
  const gutter = Math.max(widestLabel(labels), MIN_LABEL_ROOM) + TICK_GAP;
  // The labels are right-aligned at the group's origin (`padding: 0`), which
  // Apex puts at gutter - 18 + offsetX; that should be gutter - TICK_GAP.
  const offsetX = APEX_AXIS_GROUP_SHIFT - TICK_GAP;
  return {
    labels: { minWidth: gutter, maxWidth: gutter, padding: 0, offsetX },
    // The line is drawn at the group's origin + 31 + its own offset, and
    // belongs at the gutter itself, where the plot begins.
    axisBorder: { offsetX: APEX_AXIS_GROUP_SHIFT - offsetX - APEX_AXIS_LINE_X },
  };
}

/**
 * The plot's padding inside the chart: none on the left, where the gutter does
 * the work, and on the right exactly enough for whichever needs more -- the end
 * marker, or half the last time label, which is centered on the plot's end.
 *
 * Apex *adds* half the widest time label to any right padding narrower than it,
 * so "8px, plus 12 when the labels read 6.66" left 20px of nothing; as wide as
 * the label's half already, it adds nothing.
 */
export function plotPadding(timeLabels: string[]): NonNullable<ApexGrid['padding']> {
  return {
    top: -10,
    right: Math.max(END_GAP, Math.ceil(widestLabel(timeLabels) / 2) + 1),
    bottom: -6,
    left: 0,
  };
}
