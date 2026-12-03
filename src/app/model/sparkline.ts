/**
 * A graph row's small chart: the quantity over the whole cycle, drawn small
 * enough to sit in the row beside its number.
 *
 * It is there so a closed row says what opening it gives you -- a curve -- and
 * so it is not mistaken for the read-only name-and-value lists elsewhere in
 * the panels, which look like it in every other way. It is also a reading of
 * its own: where the peaks are, and where in the cycle the dot is now.
 *
 * Pure geometry, in the chart's own pixels, y down as an SVG has it.
 */

export const SPARK_WIDTH = 56;
export const SPARK_HEIGHT = 18;
/** Room for the dot's radius and the line's width at every edge. */
const INSET = 2.5;

/** One curve: a value per sample taken, NaN where the solve had none (drawn as a gap). */
export interface SparkSeries {
  values: number[];
  color: string;
}

export interface SparkDot {
  x: number;
  y: number;
  color: string;
}

export interface Sparkline {
  lines: { d: string; color: string }[];
  /**
   * Where the pose on screen sits on each line, from the values read at it:
   * one per series in the order they were given.
   */
  dots(sample: number, values: number[]): SparkDot[];
}

/** The range a set of values spans, opened up where they barely move. */
function rangeOf(values: number[]): { min: number; span: number } | undefined {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return undefined;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min;
  // A quantity that holds still is a flat line through the middle, not its
  // round-off blown up to fill the chart.
  if (span <= 1e-9 * Math.max(1, Math.abs(max), Math.abs(min))) {
    return { min: min - 1, span: 2 };
  }
  return { min, span };
}

function pathThrough(points: ({ x: number; y: number } | undefined)[]): string {
  let d = '';
  let drawing = false;
  for (const point of points) {
    if (!point) {
      drawing = false;
      continue;
    }
    d += `${drawing ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    drawing = true;
  }
  return d;
}

/**
 * Values against time. `samples` says which of the cycle's `count` samples
 * each value was read at, so a chart taken at every fifth sample still puts
 * the dot where the playhead is. Every series shares one vertical scale, as
 * the components do on the full plot.
 */
export function timeSparkline(
  series: SparkSeries[],
  samples: number[],
  count: number
): Sparkline | undefined {
  const range = rangeOf(series.flatMap((one) => one.values));
  if (!range || count < 2) return undefined;
  const xAt = (sample: number) => INSET + (sample / (count - 1)) * (SPARK_WIDTH - 2 * INSET);
  const yAt = (value: number) =>
    SPARK_HEIGHT - INSET - ((value - range.min) / range.span) * (SPARK_HEIGHT - 2 * INSET);
  const lines = series.map((one) => ({
    color: one.color,
    d: pathThrough(
      one.values.map((value, index) =>
        Number.isFinite(value) ? { x: xAt(samples[index]), y: yAt(value) } : undefined
      )
    ),
  }));
  return {
    lines,
    dots: (sample, values) =>
      series.flatMap((one, index) =>
        Number.isFinite(values[index])
          ? [{ x: xAt(sample), y: yAt(values[index]), color: one.color }]
          : []
      ),
  };
}

/**
 * A position drawn as the path it makes -- y against x, one scale for both, so
 * the shape is the shape the joint draws on the grid, flipped into y-down.
 */
export function pathSparkline(xs: number[], ys: number[], color: string): Sparkline | undefined {
  const rx = rangeOf(xs);
  const ry = rangeOf(ys);
  if (!rx || !ry) return undefined;
  const scale = Math.min((SPARK_WIDTH - 2 * INSET) / rx.span, (SPARK_HEIGHT - 2 * INSET) / ry.span);
  const offX = (SPARK_WIDTH - rx.span * scale) / 2;
  const offY = (SPARK_HEIGHT - ry.span * scale) / 2;
  const place = (x: number, y: number) =>
    Number.isFinite(x) && Number.isFinite(y)
      ? { x: offX + (x - rx.min) * scale, y: SPARK_HEIGHT - offY - (y - ry.min) * scale }
      : undefined;
  return {
    lines: [{ color, d: pathThrough(xs.map((x, index) => place(x, ys[index]))) }],
    dots: (_sample, values) => {
      const at = place(values[0], values[1]);
      return at ? [{ ...at, color }] : [];
    },
  };
}
