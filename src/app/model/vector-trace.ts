/**
 * Velocity, acceleration and force, drawn on the mechanism itself.
 *
 * A graph answers "how big is this at each instant"; a vector trace answers
 * "which way does it point, and where". The two are the same numbers — this
 * module and the analysis graphs both read `AnalysisSampleService` — but a
 * reader trying to see why a coupler point slows at the top of its stroke is
 * asking about direction, and a curve of magnitude against time cannot show it.
 *
 * Arithmetic and a palette. Its one import is the analysis series' colors,
 * which is the point: the arrows and the plots are the same numbers and are
 * drawn in the same inks. The caller hands in two closures — where the part is
 * at a sample, and what the quantity reads there — so the service graph stays
 * on the service side of the line.
 */
import { ANALYSIS_SERIES_COLORS } from './analysis-series';

/** The three things a part can have drawn on it. */
export type VectorQuantity = 'velocity' | 'acceleration' | 'force';

/** A point and the vector leaving it, both in internal model units. */
export interface VectorArrow {
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Drawn well short of its true length, so it wears a break mark. */
  broken?: boolean;
}

/** Spatial spacing is one swept span divided by this count; short paths get fewer arrows. */
export const PATH_ARROW_COUNT = 16;

/**
 * How long a typical large arrow is, as a fraction of what the machine sweeps.
 *
 * Velocity is a length per second, acceleration a length per second squared
 * and a force is not a length at all, so none of the three has a size on the
 * drawing until one is chosen. Each is normalized against its own cycle, which
 * keeps the three from being drawn at wildly different sizes on one picture.
 *
 * The yardstick is a high percentile of the cycle rather than its maximum. A
 * machine driven by a rocker or a reciprocating input passes through a dead
 * point where a velocity or acceleration spikes, and scaling every arrow
 * against that one instant left one arrow huge and the rest of the cycle as
 * dots. For a machine with no spike the two are the same number.
 */
export const REFERENCE_ARROW_FRACTION = 0.085;

/** Which magnitude of the cycle is drawn at the reference length. */
export const REFERENCE_PERCENTILE = 0.85;

/**
 * The longest any arrow is drawn, in reference lengths.
 *
 * Above the reference an arrow keeps growing, but more and more slowly, and
 * never past this. The cap is what keeps a spike -- or a drag through a dead
 * point, while the path is held at its pre-drag size -- from throwing an arrow
 * across the drawing.
 */
export const ARROW_CAP = 1.6;

/**
 * Drawn shorter than this fraction of its true length, an arrow carries a
 * break mark across its shaft: the drafting sign for "not to scale".
 */
const BREAK_RATIO = 1.25;

/** What one trace's arrows are measured against. */
export interface ArrowSizing {
  /** The magnitude drawn at the reference length, in the quantity's own units. */
  reference: number;
  /** The reference length, in model units. */
  length: number;
}

/**
 * Lengths in reference units: linear up to the reference, then easing into
 * the cap with the same slope at the join, so nothing visibly kinks.
 */
export function easedRatio(ratio: number): number {
  if (ratio <= 1) return ratio;
  const room = ARROW_CAP - 1;
  return 1 + room * (1 - Math.exp(-(ratio - 1) / room));
}

/** One arrow for this value at this tail, eased and marked where it had to be. */
export function sizedArrow(
  x: number,
  y: number,
  value: { x: number; y: number },
  sizing: ArrowSizing
): VectorArrow | undefined {
  const magnitude = Math.hypot(value.x, value.y);
  if (!Number.isFinite(magnitude) || !(sizing.reference > 0)) return undefined;
  const ratio = magnitude / sizing.reference;
  const drawn = easedRatio(ratio);
  if (drawn * sizing.length < 1e-6) return undefined;
  const perUnit = (drawn * sizing.length) / magnitude;
  return {
    x,
    y,
    dx: value.x * perUnit,
    dy: value.y * perUnit,
    broken: ratio > drawn * BREAK_RATIO,
  };
}

/** The one arrow at the pose on screen, as a path, or '' where there is none to draw. */
export function liveArrowPath(
  tail: { x: number; y: number },
  value: { x: number; y: number },
  sizing: ArrowSizing
): string {
  const arrow = sizedArrow(tail.x, tail.y, value, sizing);
  return arrow ? arrowPath([arrow]) : '';
}

/** The magnitude at this fraction of a sorted list, interpolated. */
function percentile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const at = fraction * (sorted.length - 1);
  const low = Math.floor(at);
  const high = Math.min(sorted.length - 1, low + 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

/**
 * What each quantity is drawn in: the analysis graphs' own series palette.
 *
 * These arrows and those plots are the same numbers seen two ways, so a reader
 * who has learned a color on one should meet it on the other. The first cut
 * used a green and a purple that appear nowhere else in the app, which made
 * them look like a fourth kind of thing.
 *
 * Velocity and acceleration are the pair that can be on together, so they take
 * the two that carry furthest over indigo bars on a white grid. The palette's
 * indigo goes to force, which is only ever offered in Force Analysis and so
 * never shares a drawing with them.
 */
export const VECTOR_INK: Record<VectorQuantity, string> = {
  velocity: ANALYSIS_SERIES_COLORS.Y,
  acceleration: ANALYSIS_SERIES_COLORS.Z,
  force: ANALYSIS_SERIES_COLORS.X,
};

/** The switch's label, in the menu and anywhere else that names one. */
export const VECTOR_LABEL: Record<VectorQuantity, string> = {
  velocity: 'Velocity Vectors',
  acceleration: 'Acceleration Vectors',
  force: 'Force Vectors',
};

/**
 * The app's own glyphs, registered in `AppComponent`: an open arrow leaving a
 * hollow joint for velocity, two heads on the same shaft for acceleration,
 * and the arrow turned round -- a load arriving at the joint -- for force.
 */
export const VECTOR_ICON: Record<VectorQuantity, string> = {
  velocity: 'vector_velocity',
  acceleration: 'vector_acceleration',
  force: 'vector_force',
};

/** Why a part will not take one, in three or four words and a sentence. */
export interface VectorTraceRefusal {
  short: string;
  long: string;
}

/** One part's whole cycle, ready for the canvas. */
export interface DrawnVectorTrace {
  key: string;
  quantity: VectorQuantity;
  ink: string;
  /** Every path arrow, as one `d`. */
  d: string;
}

/** The one arrow at the pose on screen, drawn heavier than the path's. */
export interface LiveVectorArrow {
  key: string;
  ink: string;
  /** The tail, so the canvas can put a dot on it. */
  x: number;
  y: number;
  d: string;
}

/**
 * The plane part of a solved sample, or nothing where it did not solve.
 *
 * `AnalysisSampleService` answers in the order a graph plots -- x, y, and the
 * magnitude where one is plotted -- and returns NaNs rather than dropping a
 * sample, so that a curve keeps a gap in the right place. An arrow has no way
 * to draw a gap; it is simply not drawn.
 */
export function planar(values: number[]): { x: number; y: number } | undefined {
  if (values.length < 2) return undefined;
  const [x, y] = values;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
}

/** One SVG path holding every arrow given to it: shaft, then two barbs. */
export function arrowPath(arrows: VectorArrow[]): string {
  return arrows
    .map(oneArrow)
    .filter((piece) => piece !== '')
    .join(' ');
}

/** The head is a fraction of the shaft, so a short arrow still reads as one. */
const HEAD_LENGTH_FRACTION = 0.26;
const HEAD_HALF_WIDTH_FRACTION = 0.42;

function oneArrow({ x, y, dx, dy, broken }: VectorArrow): string {
  const length = Math.hypot(dx, dy);
  // Below this the head would be larger than the shaft and the arrow reads as
  // a blot. A quantity that is genuinely zero at this instant draws nothing,
  // which is the truth about it.
  if (!Number.isFinite(length) || length < 1e-6) return '';
  const tipX = x + dx;
  const tipY = y + dy;
  const unitX = dx / length;
  const unitY = dy / length;
  const head = length * HEAD_LENGTH_FRACTION;
  const baseX = tipX - head * unitX;
  const baseY = tipY - head * unitY;
  const halfX = -unitY * head * HEAD_HALF_WIDTH_FRACTION;
  const halfY = unitX * head * HEAD_HALF_WIDTH_FRACTION;
  const arrow =
    `M ${round(x)} ${round(y)} L ${round(tipX)} ${round(tipY)} ` +
    `M ${round(baseX + halfX)} ${round(baseY + halfY)} L ${round(tipX)} ${round(tipY)} ` +
    `M ${round(baseX - halfX)} ${round(baseY - halfY)} L ${round(tipX)} ${round(tipY)}`;
  return broken ? `${arrow} ${breakMark(x, y, unitX, unitY, length, head)}` : arrow;
}

/** Two short slashes across the shaft, a little behind its middle. */
function breakMark(
  x: number,
  y: number,
  unitX: number,
  unitY: number,
  length: number,
  head: number
): string {
  const half = head * 0.55;
  // Slanted rather than square to the shaft, so they read as a break and not
  // as a tick on a scale.
  const slashX = (-unitY + unitX * 0.6) * half;
  const slashY = (unitX + unitY * 0.6) * half;
  return [0.38, 0.46]
    .map((along) => {
      const cx = x + unitX * length * along;
      const cy = y + unitY * length * along;
      return `M ${round(cx - slashX)} ${round(cy - slashY)} L ${round(cx + slashX)} ${round(cy + slashY)}`;
    })
    .join(' ');
}

/** Four decimals is finer than the drawing can express; more is just bytes. */
function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/** Evenly spaced sample indices, never more of them than there are samples. */
export function arrowSampleIndices(samples: number, wanted = PATH_ARROW_COUNT): number[] {
  if (samples <= 0) return [];
  const count = Math.min(wanted, samples);
  const indices: number[] = [];
  for (let step = 0; step < count; step++) {
    indices.push(Math.round((step * (samples - 1)) / Math.max(1, count - 1)));
  }
  // The last sample of a closed cycle is the first pose again, so an arrow at
  // each end lands two on the same spot.
  return [...new Set(indices)];
}

/** What one part's trace comes out as: the arrows, and the size they were drawn at. */
export interface VectorTraceShape {
  /** Every path arrow, as one `d`. */
  d: string;
  /** What the arrows were measured against — the live arrow uses it too. */
  sizing: ArrowSizing;
  /** The largest magnitude anywhere in the cycle, in the quantity's own units. */
  largest: number;
}

/**
 * A whole cycle of one quantity on one part.
 *
 * The yardstick is taken over every solved sample rather than over the two
 * dozen that get an arrow: the live arrow at the current pose is drawn against
 * the same one, and measuring a subset would let it outgrow the path's.
 */
export function buildVectorTrace(
  samples: number,
  at: (index: number) => { x: number; y: number } | undefined,
  vectorAt: (index: number) => { x: number; y: number } | undefined,
  span: number
): VectorTraceShape | undefined {
  if (samples <= 0 || !(span > 0)) return undefined;
  const magnitudes: number[] = [];
  for (let index = 0; index < samples; index++) {
    const value = vectorAt(index);
    if (!value) continue;
    const magnitude = Math.hypot(value.x, value.y);
    if (Number.isFinite(magnitude)) magnitudes.push(magnitude);
  }
  magnitudes.sort((a, b) => a - b);
  const largest = magnitudes[magnitudes.length - 1] ?? 0;
  if (largest <= 0) return undefined;
  // A quantity that is zero for most of the cycle still has a size: fall back
  // to the largest when the percentile lands on the zeros.
  const typical = percentile(magnitudes, REFERENCE_PERCENTILE);
  const sizing: ArrowSizing = {
    reference: typical > 0 ? typical : largest,
    length: span * REFERENCE_ARROW_FRACTION,
  };
  const arrows: VectorArrow[] = [];
  for (let index = 0; index < samples; index++) {
    const tail = at(index);
    const value = vectorAt(index);
    if (!tail || !value) continue;
    if (!Number.isFinite(value.x) || !Number.isFinite(value.y)) continue;
    if (!Number.isFinite(tail.x) || !Number.isFinite(tail.y)) continue;
    const arrow = sizedArrow(tail.x, tail.y, value, sizing);
    if (!arrow) continue;
    // Space tails in the drawing, not in time. A short reciprocating stroke
    // should not receive the same dense two dozen arrows as a full revolution.
    // Keep a return pass when its vectors point the other way, but suppress
    // overlapping arrows that tell the same story at the same place.
    const crowded = arrows.some(
      (other) =>
        Math.hypot(other.x - tail.x, other.y - tail.y) < span / PATH_ARROW_COUNT &&
        (other.dx * arrow.dx + other.dy * arrow.dy) /
          (Math.hypot(other.dx, other.dy) * Math.hypot(arrow.dx, arrow.dy)) >
          0.5
    );
    if (crowded) continue;
    arrows.push(arrow);
  }
  return { d: arrowPath(arrows), sizing, largest };
}

/** How big this machine is on the drawing: the box its cycle sweeps out. */
export function sweptSpanOf(frames: { x: number; y: number }[][], fallback: number): number {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  frames.forEach((frame) =>
    frame.forEach((joint) => {
      minX = Math.min(minX, joint.x);
      maxX = Math.max(maxX, joint.x);
      minY = Math.min(minY, joint.y);
      maxY = Math.max(maxY, joint.y);
    })
  );
  const span = Math.hypot(maxX - minX, maxY - minY);
  // A machine whose joints all sit on one point sweeps nothing; one user
  // length keeps the arrows from collapsing to nothing with it.
  return Number.isFinite(span) && span > 0 ? span : fallback;
}
