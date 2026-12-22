/**
 * Where the drawing may stand, and where it currently stands.
 *
 * The canvas is full-bleed: every panel, strip and card in the app floats over
 * it, so the window is not the same thing as the space a reader can see the
 * linkage in. Framing to the window is what put a mechanism half under the Edit
 * panel with a third of the window empty beside it. Everything here is in
 * client pixels, which is the only frame of reference the chrome and the canvas
 * share.
 */

import { MODEL_SCALE } from '../model/render-scale';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Chrome declares which window edge it hugs; nothing here knows its name. */
export type CanvasEdge = 'left' | 'right' | 'top' | 'bottom';

/**
 * Below this the free rect is not worth respecting on that axis.
 *
 * A window small enough that the chrome meets in the middle is better served by
 * drawing under a panel than by fitting the linkage into a sliver of what is
 * left. Relaxed one axis at a time: a short window has plenty of room across
 * and should keep its horizontal framing, and a phone-narrow one keeps its
 * vertical framing for the same reason.
 */
const MIN_FREE_SIDE = 160;

export function centerOf(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/**
 * The part of the canvas nothing is standing on.
 *
 * Found by asking the chrome rather than by naming it: a card that occludes the
 * canvas carries `data-canvas-inset` saying which edge it hugs, so a panel
 * added later is framed around without this file being touched. A card parked
 * off screen -- a closed drawer, a hidden panel -- reports a rect outside the
 * canvas and so pushes nothing.
 *
 * A side panel is only worth standing beside while there is room beside it. On
 * a narrow window the mode panel can take four fifths of the width, and framing
 * into the sliver that is left -- or, worse, giving up and framing to the whole
 * window, which puts the drawing squarely behind the panel -- are both worse
 * than going under it and coming out below. So the side cards are offered two
 * ways: standing beside them, and standing clear of the edge each one is
 * anchored to. Beside wins whenever it is roomy, which is every ordinary
 * window; otherwise the larger of the two does.
 */
export function freeCanvasRect(canvas: Element, doc: Document = document): Rect {
  const full = visibleCanvas(canvas, doc);
  const cards = [...doc.querySelectorAll<HTMLElement>('[data-canvas-inset]')].filter((card) => {
    const box = card.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  });
  const beside = apply(full, cards, false);
  if (roomy(beside)) return beside;
  const under = apply(full, cards, true);
  const best = area(under) > area(beside) ? under : beside;
  // Neither arm exists at all -- the chrome meets in both directions, which
  // only a window shorter than its own strips can manage. Drawing through them
  // is the last thing left, one axis at a time.
  return area(best) > 0 ? best : relaxed(full, beside);
}

/**
 * The part of the canvas the reader can actually reach.
 *
 * The canvas is the whole screen -- the large viewport -- so on a phone browser
 * its last hundred points are behind the browser's own toolbar: painted, and
 * showing through, but not anywhere a drawing can be put. Framed into them, a
 * mechanism hangs half under Safari, and every card that stands on the bottom
 * edge is measured against an edge the reader cannot see.
 *
 * `documentElement.clientHeight` is that smaller viewport, and it is in the
 * same units as the rect it is trimming. `visualViewport` also knows where the
 * browser's bars are and is the tempting answer, but it reports the *visual*
 * viewport, which a pinch rescales -- so at any zoom but 1 the two numbers are
 * in different coordinate systems and the trim is wrong by the zoom factor.
 */
function visibleCanvas(canvas: Element, doc: Document): Rect {
  const bounds = canvas.getBoundingClientRect();
  const root = doc.documentElement;
  const bottom = root.clientHeight > 0 ? Math.min(bounds.bottom, root.clientHeight) : bounds.bottom;
  const right = root.clientWidth > 0 ? Math.min(bounds.right, root.clientWidth) : bounds.right;
  return {
    x: bounds.left,
    y: bounds.top,
    width: Math.max(0, right - bounds.left),
    height: Math.max(0, bottom - bounds.top),
  };
}

/** Whether a rect is big enough in both directions to frame a drawing in. */
function roomy(rect: Rect): boolean {
  return rect.width >= MIN_FREE_SIDE && rect.height >= MIN_FREE_SIDE;
}

function area(rect: Rect): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

/**
 * Cut the cards out of the canvas.
 *
 * With `sidewaysUnder`, a left or right card gives up its own edge and takes
 * the one it hangs from instead -- which is the difference between standing
 * beside a panel and standing below it.
 */
function apply(full: Rect, cards: HTMLElement[], sidewaysUnder: boolean): Rect {
  let left = full.x;
  let right = full.x + full.width;
  let top = full.y;
  let bottom = full.y + full.height;

  for (const card of cards) {
    const box = card.getBoundingClientRect();
    let edge = card.dataset['canvasInset'] as CanvasEdge;
    if (sidewaysUnder && (edge === 'left' || edge === 'right')) {
      // Whichever of the canvas's own top and bottom this card is nearer to is
      // the one it hangs from, and so the one it has to be cleared past.
      const fromTop = box.top - full.y;
      const fromBottom = full.y + full.height - box.bottom;
      edge = fromTop <= fromBottom ? 'top' : 'bottom';
    }
    switch (edge) {
      case 'left':
        if (box.right > left) left = Math.min(box.right, full.x + full.width);
        break;
      case 'right':
        if (box.left < right) right = Math.max(box.left, full.x);
        break;
      case 'top':
        if (box.bottom > top) top = Math.min(box.bottom, full.y + full.height);
        break;
      case 'bottom':
        if (box.top < bottom) bottom = Math.max(box.top, full.y);
        break;
    }
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The last resort, one axis at a time.
 *
 * A phone-shape window has no width to spare and plenty of height; a very short
 * one is the other way round. Giving up both because one of them ran out threw
 * away framing that was working.
 */
function relaxed(full: Rect, rect: Rect): Rect {
  const wide = rect.width >= MIN_FREE_SIDE;
  const tall = rect.height >= MIN_FREE_SIDE;
  return {
    x: wide ? rect.x : full.x,
    y: tall ? rect.y : full.y,
    width: wide ? rect.width : full.width,
    height: tall ? rect.height : full.height,
  };
}

/**
 * The box the drawing actually occupies on screen, or null if nothing is drawn.
 *
 * Measured off the layers the reader sees rather than off the whole canvas: the
 * grid ruling and the axes are drawn to the viewport, so a bounding box that
 * includes them is always exactly the window and a fit against it is a no-op.
 * `getBoundingClientRect` rather than `getBBox` because these layers carry
 * their own y-flip and the pan/zoom above it, and only the client rect has all
 * of that already applied.
 */
export function drawingScreenBox(
  layerIds: readonly string[],
  doc: Document = document
): Rect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const id of layerIds) {
    const layer = doc.getElementById(id);
    if (!layer) continue;
    const box = layer.getBoundingClientRect();
    // An empty holder reports a zero rect at the origin, which would drag the
    // union to the top-left corner of the window.
    if (box.width <= 0 && box.height <= 0) continue;
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.right);
    bottom = Math.max(bottom, box.bottom);
  }
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Whether one box sits inside another, allowing a little overhang. */
export function fitsInside(inner: Rect, outer: Rect, slack = 0): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack
  );
}

/** Whether two rects are the same to within a pixel, for settle detection. */
export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b;
  return (
    Math.abs(a.x - b.x) < 1 &&
    Math.abs(a.y - b.y) < 1 &&
    Math.abs(a.width - b.width) < 1 &&
    Math.abs(a.height - b.height) < 1
  );
}

/**
 * The layers a fit is about.
 *
 * The grid ruling and the axes are drawn to the viewport, so they are always
 * exactly as big as the window: a bounding box that includes them cannot be
 * fitted to anything. Ordered as they are drawn, which is only for reading.
 */
export const DRAWING_LAYERS = [
  'railHolder',
  'jointBGHolder',
  'motorHolder',
  'linkHolder',
  'sliderHolder',
  'jointHolder',
  'jointTagHolder',
  'linkTagHolder',
  'pathsHolder',
  'forcesHolder',
  // Synthesis is drawing too: in that mode the positions being designed for are
  // often the only thing on the canvas, and a fit that could not see them
  // framed an empty grid and left them off the side of it.
  'synthesis',
] as const;

const SCENERY_LAYERS = [
  'backgroundImageHolder',
  'backgroundImageHandles',
  'backgroundImageGrips',
  'comTagHolder',
] as const;

/** The canvas's own top-left and size in client pixels, which `pan` is measured from. */
export function canvasBounds(doc: Document = document): Rect | null {
  const canvas = doc.getElementById('canvas');
  if (!canvas) return null;
  const box = canvas.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
}

/** The matrix the canvas is drawn under right now, which may be a frame old. */
export function drawnMatrix(doc: Document = document): DOMMatrix | null {
  const viewport = doc.querySelector('svg#canvas > g') as SVGGElement | null;
  const matrix = viewport?.getCTM();
  return matrix && matrix.a > 0 && matrix.d > 0 ? matrix : null;
}

/** Where a model box currently sits on screen, in client pixels. */
export function screenBoxOf(box: Rect, doc: Document = document): Rect | null {
  const canvas = canvasBounds(doc);
  const matrix = drawnMatrix(doc);
  if (!canvas || !matrix) return null;
  return {
    x: canvas.x + matrix.e + matrix.a * box.x,
    y: canvas.y + matrix.f + matrix.d * box.y,
    width: matrix.a * box.width,
    height: matrix.d * box.height,
  };
}

/** Hide non-linkage scenery layers while measuring, returning a restore callback. */
export function hideSceneryWhileMeasuring(doc: Document = document): () => void {
  const layers = SCENERY_LAYERS.map((id) => doc.getElementById(id)).filter(
    (node): node is HTMLElement => node !== null
  );
  // A plain bar's mark is painted with its body, outside #comTagHolder (#403).
  const hidden = [...layers, ...doc.querySelectorAll<SVGElement>('[data-com-mark]')];
  const was = hidden.map((node) => node.style.display);
  hidden.forEach((node) => (node.style.display = 'none'));
  return () => hidden.forEach((node, index) => (node.style.display = was[index]));
}

/**
 * The drawing's box in model units, with non-linkage scenery hidden while measuring.
 *
 * Measured on screen and divided back by the matrix that drew it, rather than
 * asked for as a `getBBox`: a joint is a nested `<svg>` that overflows its
 * own 20x20 box, so the bounding box the browser reports for the layers is
 * not the ink the reader sees.
 */
export function measureDrawingBox(doc: Document = document): Rect | null {
  const restoreScenery = hideSceneryWhileMeasuring(doc);
  const box = drawingScreenBox(DRAWING_LAYERS, doc);
  restoreScenery();
  const canvas = canvasBounds(doc);
  const drawnUnder = drawnMatrix(doc);
  if (!box || !canvas || !drawnUnder) return null;
  return {
    x: (box.x - canvas.x - drawnUnder.e) / drawnUnder.a,
    y: (box.y - canvas.y - drawnUnder.f) / drawnUnder.d,
    width: box.width / drawnUnder.a,
    height: box.height / drawnUnder.d,
  };
}

/**
 * Minor lines to a major cell, decided by the major cell.
 *
 * The rule is that the minor step has to be a round number too (1, 2, or 5 of a
 * decade), so major 1 -> 10 divisions, major 2 -> 4 divisions, major 5 -> 5
 * divisions, and major 10 -> 10 divisions.
 */
export function minorDivisionsFor(majorModelUnits: number): number {
  const units = majorModelUnits / MODEL_SCALE;
  if (!(units > 0) || !Number.isFinite(units)) return 5;
  const decade = 10 ** Math.floor(Math.log10(units) + 1e-9);
  const mantissa = units / decade;
  const step = [1, 2, 5, 10].reduce((best, candidate) =>
    Math.abs(candidate - mantissa) < Math.abs(best - mantissa) ? candidate : best
  );
  return step === 2 ? 4 : step === 5 ? 5 : 10;
}

/**
 * How far apart the labeled lines go at this zoom.
 *
 * One, two or five of whatever decade fits, which is the ladder every graph
 * paper and plotting library climbs: 0.5, 1, 2, 5, 10, 20, 50. Five minor
 * lines to a major, so the labeled lines land on round numbers and the
 * grid subdivides at a steady rate rather than in jumps.
 *
 * It used to halve and quarter its way down from a fixed starting size,
 * which is a one-two-four ladder: the labels came out on multiples of four
 * and the lines between them on quarters of whatever the label said.
 */
export function cellSizeFor(zoom: number, fallback: number): number {
  const MAX_MAJOR_PX = 200;
  const unitsPerMajor = MAX_MAJOR_PX / (zoom * MODEL_SCALE);
  if (!(unitsPerMajor > 0) || !Number.isFinite(unitsPerMajor)) {
    return fallback;
  }
  // The largest one, two or five of this decade that still fits the budget.
  const decade = 10 ** Math.floor(Math.log10(unitsPerMajor));
  const majorUnits = [5, 2, 1].find((step) => decade * step <= unitsPerMajor) ?? 1;
  return decade * majorUnits * MODEL_SCALE;
}

/** Offset between two screen-space centers, preserved through panel changes. */
export function centerOffset(box: Rect, reference: Rect) {
  const center = centerOf(box);
  const origin = centerOf(reference);
  return { x: center.x - origin.x, y: center.y - origin.y };
}

/** Zoom relative to the SVG origin, centered on the uncovered canvas. */
export function zoomAnchor(free: Rect | null) {
  const canvas = canvasBounds();
  if (!canvas || !free) return { x: 0, y: 0 };
  const middle = centerOf(free);
  return { x: middle.x - canvas.x, y: middle.y - canvas.y };
}
