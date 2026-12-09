/**
 * The heights of the phone's bottom card (#396), and how a drag settles on one.
 *
 * - **Small**: the title row and the primary row, the controls used most for
 *   what is selected, with the next heading peeking under them. The resting
 *   height, and never less than the title.
 * - **Half**: half the window, transport included.
 * - **Full**: everything but the top strip and the 30% of the window the
 *   drawing always keeps.
 *
 * The card stops only at these heights, the way a map app's sheet does: it
 * follows the finger while it is held, and settles on one when it is let go.
 * Heights too close together to tell apart are one height (`MIN_GAP_PX`), so a
 * short phone has two stops rather than three that feel like two and a half.
 */
export type SheetHeight = 'small' | 'half' | 'full';

/** What the drawing keeps at every height, as a share of the window. */
export const DRAWING_SHARE = 0.3;

/**
 * Two heights closer than this are one stop.
 *
 * Chosen by eye on a 390x664 phone, where Half and Full came out 73px apart:
 * a drag between them moved the card so little that it read as the card
 * refusing to go further, not as a third height.
 */
export const MIN_GAP_PX = 96;

/** The measurements the heights are worked out from, in CSS pixels. */
export interface SheetMetrics {
  /** The window's height. */
  viewport: number;
  /** Where the top strip's cards end. */
  stripBottom: number;
  /** The transport pinned under the card, or 0 where there is none. */
  transport: number;
  /**
   * What stands on top of the card, the tutorial's band, or 0. Everything
   * under the drawing is counted together, so the card gives up this much at
   * every height.
   */
  band?: number;
  /**
   * The band folded to its one row, which is what it is above Small; the
   * band's full height where it does not fold.
   */
  bandFolded?: number;
  /** How tall the card would be with nothing capping it. */
  natural: number;
  /** How tall the card is down to the end of its primary row and the peek. */
  small: number;
  /** Share of the viewport kept for the drawing at Full (defaults to DRAWING_SHARE). */
  drawingShare?: number;
  /** Share of the viewport targeted for Half (defaults to 0.5). */
  halfShare?: number;
  /** Optional content-aware target height for Half in CSS pixels. */
  halfPx?: number;
  /** Minimum pixel gap required between adjacent stops (defaults to MIN_GAP_PX). */
  minGap?: number;
}

/**
 * How tall the card is at each height, after every cap.
 *
 * Half folds into Full when the two are too close to tell apart, or when Half
 * is hardly more than Small; and when even Full is hardly more than Small, the
 * card simply shows all of it at every height rather than hide a sliver.
 */
export function sheetHeights(m: SheetMetrics): Record<SheetHeight, number> {
  const cap = (px: number): number => Math.max(0, Math.round(Math.min(px, m.natural)));
  const drawingShare = m.drawingShare ?? DRAWING_SHARE;
  const halfShare = m.halfShare ?? 0.5;
  const minGap = m.minGap ?? MIN_GAP_PX;
  // Above Small the band is folded; at Small it is whole, and everything
  // under the drawing still fits in half the window.
  const under = m.transport + (m.bandFolded ?? m.band ?? 0);
  let full = cap(m.viewport - m.stripBottom - drawingShare * m.viewport - under);
  const halfTarget = m.halfPx !== undefined ? m.halfPx : m.viewport * halfShare - under;
  const smallRoom = Math.max(
    Math.min(cap(m.small), 92),
    cap(m.viewport * 0.5 - m.transport - (m.band ?? 0))
  );
  let small = Math.min(full, cap(m.small), smallRoom);
  let half = Math.min(full, Math.max(small, cap(halfTarget)));
  if (full - half < minGap || half - small < minGap) half = full;
  if (full - small < minGap) {
    if (m.natural <= full) small = half = full;
    else half = full;
  }
  // Opening folds the tutorial's band, so a stop above Small can leave the
  // whole sheet shorter than Small with the band whole, and a finger pushing
  // the sheet up would watch its top come down. Such a stop opens nothing.
  const whole = m.band ?? 0;
  const folded = m.bandFolded ?? whole;
  const growsTheSheet = (px: number): boolean => px + folded > small + whole;
  if (!growsTheSheet(half)) half = full;
  if (!growsTheSheet(full)) half = full = small;
  return { small, half, full };
}

/**
 * The heights that are separate stops, smallest first. Small always is one;
 * a Half folded into Full is not, so the top stop is called Full.
 */
export function stopsOf(px: Record<SheetHeight, number>): SheetHeight[] {
  const stops: SheetHeight[] = ['small'];
  if (px.half > px.small + 1 && px.full > px.half + 1) stops.push('half');
  if (px.full > px.small + 1) stops.push('full');
  return stops;
}

/** A release faster than this, in px/ms, always moves at least one stop. */
export const FLICK_SPEED = 0.5;

/**
 * How far a release carries, in ms of travel at the release speed.
 *
 * The card is aimed where it would coast to if it slowed the way a flicked
 * list does (a deceleration of 0.99 per ms, which carries v·0.99/0.01), and
 * settles on the stop nearest that point. That is what makes a gentle toss go
 * one stop and a hard one go two, without a threshold anyone can feel.
 */
export const PROJECTION_MS = 99;

/**
 * Where a drag of the card settles.
 *
 * On the stop nearest to where the release would carry it. A flick always
 * moves at least one stop from where the drag began, in its own direction, so
 * a quick short swipe is never wasted.
 */
export function settleHeight(
  from: SheetHeight,
  released: number,
  speed: number,
  px: Record<SheetHeight, number>
): SheetHeight {
  const stops = stopsOf(px);
  // Upward on screen is a negative speed and a taller card.
  const aimed = released - speed * PROJECTION_MS;
  const landing = nearestIndex(stops, px, aimed);
  if (Math.abs(speed) <= FLICK_SPEED) return stops[landing];
  const step = -Math.sign(speed);
  const start = stops.indexOf(from) >= 0 ? stops.indexOf(from) : nearestIndex(stops, px, released);
  const atLeast = Math.max(0, Math.min(stops.length - 1, start + step));
  return stops[step > 0 ? Math.max(landing, atLeast) : Math.min(landing, atLeast)];
}

function nearestIndex(
  heights: SheetHeight[],
  px: Record<SheetHeight, number>,
  target: number
): number {
  let best = 0;
  heights.forEach((height, i) => {
    if (Math.abs(px[height] - target) < Math.abs(px[heights[best]] - target)) best = i;
  });
  return best;
}

/**
 * What a tap on the grabber does: from the lowest stop, up to the next one;
 * from anything taller, back down to Small.
 */
export function tappedHeight(from: SheetHeight, px: Record<SheetHeight, number>): SheetHeight {
  // By height rather than by name: a Half folded into Full is as tall as
  // Full, and a tap on it goes down.
  if (px[from] > px.small + 1) return 'small';
  const stops = stopsOf(px);
  return stops[Math.min(1, stops.length - 1)];
}

/**
 * How far the card goes past a stop it cannot pass, for a finger `excess` px
 * beyond it: it gives, less and less, rather than stopping dead, so the end of
 * the travel is felt rather than mistaken for the card being stuck.
 */
export function rubberBand(excess: number, reach = 120): number {
  if (excess <= 0) return 0;
  return reach * (1 - 1 / ((excess * 0.55) / reach + 1));
}

/**
 * How much the card floats, from 1 at Small to 0 at the next stop up.
 *
 * At Small the card is a card over the drawing, inset from the window's edges
 * with rounded corners, as a map app's sheet is when it is down; opened, it
 * runs out to the edges. Worked out from the height it has this frame, so the
 * card opens out under the finger rather than jumping at a stop. A card that
 * has nowhere to grow is always the small card.
 */
export function sheetFloat(height: number, px: Record<SheetHeight, number>): number {
  const next = px.half > px.small ? px.half : px.full;
  const span = next - px.small;
  // Within a pixel of a stop is at it: a card settled a fraction short of Half
  // should not keep a corner a twentieth of a pixel round.
  if (span <= 0 || height <= px.small + 1) return 1;
  if (height >= next - 1) return 0;
  return 1 - (height - px.small) / span;
}

/**
 * How tall the card is while the keyboard is up: everything from whatever it
 * stands on to the top strip, as a map app's sheet is while you search.
 *
 * The stops are worked out against the window with the keyboard counted as
 * something standing under the card, and on a phone that leaves the field
 * being typed in a sliver under the title. Nothing redraws until the field is
 * finished, so the drawing has nothing to show while it is covered.
 */
export function typingHeight(m: SheetMetrics): number {
  const under = m.transport + (m.bandFolded ?? m.band ?? 0);
  const room = m.viewport - m.stripBottom - TYPING_GAP_PX - under;
  return Math.max(0, Math.round(Math.min(m.natural, room)));
}

/** What the typing card keeps clear under the top strip: the one gap the strip keeps from the window. */
const TYPING_GAP_PX = 12;
