/** The pill's padding at each end, in screen pixels. */
export const PILL_PAD = 10;
/** The room a lead (a padlock, or a position's number) takes before the words. */
export const PILL_LEAD = 14;
/** The one font every pill's words are set in, as `CanvasPillComponent` draws them. */
const PILL_FONT = "500 12.5px Roboto, 'Helvetica Neue', sans-serif";
/** Roboto Medium's average advance at that size, where nothing can be measured. */
const AVERAGE_ADVANCE = 6.6;

let context: CanvasRenderingContext2D | null | undefined;
const measured = new Map<string, number>();

/**
 * How wide a pill's words set, in screen pixels.
 *
 * Measured with a canvas rather than estimated from the character count: the
 * estimate had to be generous enough for "Moves" and "Needs reassembly" both,
 * which left every long pill -- the slot hint, the start-pose warning -- with
 * a wide empty right end. A canvas measures without laying anything out, so
 * the width is known before the pill is drawn, which is when its placement
 * (`clampPill`, the hold chips' spacing) needs it. Where no canvas is to be
 * had, as under jsdom, the average advance stands in.
 */
function wordsWidth(text: string): number {
  const known = measured.get(text);
  if (known !== undefined) return known;
  if (context === undefined) {
    try {
      context = document.createElement('canvas').getContext('2d');
    } catch {
      context = null;
    }
  }
  let width = text.length * AVERAGE_ADVANCE;
  if (context) {
    context.font = PILL_FONT;
    width = context.measureText(text).width;
  }
  // Dimensions change on every frame of a drag; keep the cache from growing
  // without end.
  if (measured.size > 400) measured.clear();
  measured.set(text, width);
  return width;
}

/** How wide a canvas pill draws before zoom: its padding, its lead if any, and its words. */
export function pillWidthPx(text: string, withLead = false): number {
  return 2 * PILL_PAD + (withLead ? PILL_LEAD : 0) + wordsWidth(text);
}
