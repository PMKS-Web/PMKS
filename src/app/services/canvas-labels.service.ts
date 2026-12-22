import { Injectable, inject } from '@angular/core';
import { Joint, PrisJoint, RealJoint } from '../model/joint';
import { Link, RealLink } from '../model/link';
import { barHalfWidth, cylinderLabelOffset } from '../model/joint-marks';
import {
  bodyLabelTurns,
  jointLabelOffset,
  labelRoom,
  uprightAngle,
} from '../model/label-placement';
import { DragStateService } from './drag-state.service';
import { MechanismService } from './mechanism.service';
import { ObjectDisplayService } from './object-display.service';
import { SettingsService } from './settings.service';
import { CylinderMark, SliderMark } from './slider-mark.service';
import { ViewportService } from './viewport.service';
import { SelectedTabService } from '../selected-tab.service';
import { ActiveObjService } from './active-obj.service';

/**
 * The smallest and largest a name is drawn on screen, in pixels.
 *
 * Between the two a name scales with the zoom like everything else. Past them
 * it holds: below 11 px a name cannot be read at all, and above 16 px a short
 * drawing's names outgrow the bars they are written on.
 */
export const MIN_LABEL_PX = 11;
export const MAX_LABEL_PX = 16;

type Point = { x: number; y: number };
export interface CanvasLabel extends Point {
  ink: string;
  opacity: number;
  name: string;
  angle: number;
  outside?: boolean;
  /** This name's own size, in model units: a long name is drawn smaller. */
  fontSize?: number;
  /** The text's box in model units, for the gap cut in the lines under it. */
  width?: number;
  height?: number;
}
/** Where a body's name prefers to be, written at the size it will be drawn. */
export type PreferredLabel = (link: Link, fontSize: number) => CanvasLabel;
type Obstacle = Point & { radius: number };
type Box = Point & { width: number; height: number; angle: number };
type Placement = Point & {
  angle: number;
  frame: number;
  turns: boolean;
  outside: boolean;
  offset: Point;
  font: number;
  width: number;
  height: number;
  suppressed?: boolean;
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const offset = (p: Point, x: number, y: number): Point => ({ x: p.x + x, y: p.y + y });
const rotate = (p: Point, angle: number): Point => ({
  x: p.x * Math.cos(angle) - p.y * Math.sin(angle),
  y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
});
function frame(link: Link): number {
  if (link instanceof RealLink && link.isCircle) return 0;
  const a = link.joints[0];
  const b = link.joints.find((joint) => distance(a, joint) > 1e-7);
  return b ? Math.atan2(b.y - a.y, b.x - a.x) : 0;
}
function bodyOrigin(link: Link): Point {
  return (link instanceof RealLink && link.discCenter()) || link.joints[0];
}
function hits(box: Box, pin: Obstacle): boolean {
  // Farther from the middle than half the diagonal and the radius together,
  // a pin cannot reach the box: decided without the rotation below, which
  // placing every name runs against every pin for every place it tries.
  const far = Math.hypot(box.width, box.height) / 2 + pin.radius;
  if (Math.abs(pin.x - box.x) > far * (1 + 1e-9) || Math.abs(pin.y - box.y) > far * (1 + 1e-9)) {
    return false;
  }
  const local = rotate({ x: pin.x - box.x, y: pin.y - box.y }, -box.angle);
  return (
    Math.hypot(
      Math.max(0, Math.abs(local.x) - box.width / 2),
      Math.max(0, Math.abs(local.y) - box.height / 2)
    ) < pin.radius
  );
}
function overlaps(a: Box, b: Box): boolean {
  // Two boxes whose middles are farther apart than their half-diagonals
  // together cannot touch, whichever way they are turned.
  const far = (Math.hypot(a.width, a.height) + Math.hypot(b.width, b.height)) / 2;
  if (Math.abs(a.x - b.x) > far * (1 + 1e-9) || Math.abs(a.y - b.y) > far * (1 + 1e-9)) {
    return false;
  }
  // Separating axes of both rectangles, rather than their large axis-aligned
  // boxes: two parallel names on diagonal rods can be quite close and clear.
  for (const angle of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    const extent = (box: Box) =>
      (Math.abs(Math.cos(box.angle - angle)) * box.width +
        Math.abs(Math.sin(box.angle - angle)) * box.height) /
      2;
    const gap = Math.abs((a.x - b.x) * Math.cos(angle) + (a.y - b.y) * Math.sin(angle));
    if (gap >= extent(a) + extent(b)) return false;
  }
  return true;
}
/** Points over the letters themselves, not the padded box: a grid of 5 by 3. */
function inkPoints(box: Box): Point[] {
  const points: Point[] = [];
  for (const x of [-0.45, -0.225, 0, 0.225, 0.45]) {
    for (const y of [-0.3, 0, 0.3]) {
      const p = rotate({ x: box.width * x, y: box.height * y }, box.angle);
      points.push(offset(box, p.x, p.y));
    }
  }
  return points;
}

/**
 * The place with the lowest score, the earliest of equals, or `fallback` when
 * no place scores below Infinity.
 *
 * A score is a cheap part (pins, names, distance, order) and a dear one (path
 * tests against the furniture, the rails and the other bodies), and the dear
 * part is never negative, so a place whose cheap part already loses is not
 * tested. Tried in order of the cheap part, the winner is usually among the
 * first few tried and every place after it is dismissed unopened; tried in
 * list order, as this used to, a good place late in the list cost the path
 * tests of every place before it. Lowest score and then lowest index is the
 * same choice either way.
 */
function bestPlace(
  fallback: Point,
  candidates: Point[],
  cheapScore: (point: Point, i: number) => number,
  penalty: (point: Point, cheap: number) => number
): Point {
  const cheap = candidates.map((point, i) => cheapScore(point, i));
  let best = fallback;
  let bestScore = Infinity;
  let bestIndex = -1;
  // A score that is not a number would not sort; take the places as listed.
  const order = cheap.every(Number.isFinite)
    ? candidates.map((_, i) => i).sort((a, b) => cheap[a] - cheap[b] || a - b)
    : candidates.map((_, i) => i);
  for (const i of order) {
    if (!(cheap[i] < bestScore || (cheap[i] === bestScore && i < bestIndex))) continue;
    const score = penalty(candidates[i], cheap[i]);
    if (score < bestScore || (score === bestScore && i < bestIndex)) {
      best = candidates[i];
      bestScore = score;
      bestIndex = i;
    }
  }
  return best;
}

/**
 * Obstacles in order along x, so a place is tested only against the ones that
 * could reach it.
 *
 * `hits` and `overlaps` already answer false, before any rotation, for a pair
 * farther apart along x than their two reaches together; this leaves those
 * pairs out without asking, with a margin far wider than any rounding, so the
 * count is the count the whole list gave. Every name was tested against every
 * pin and every name placed before it, at every place it tried.
 */
class AlongX<T extends Point> {
  private readonly items: T[] = [];
  /** Anything without a finite place, which no order can hold: always tested. */
  private readonly unplaced: T[] = [];
  private widest = 0;

  constructor(
    items: T[],
    private readonly reachOf: (item: T) => number
  ) {
    items.forEach((item) => this.add(item));
  }

  add(item: T): void {
    if (!Number.isFinite(item.x)) {
      this.unplaced.push(item);
      return;
    }
    let low = 0;
    let high = this.items.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.items[middle].x <= item.x) low = middle + 1;
      else high = middle;
    }
    this.items.splice(low, 0, item);
    this.widest = Math.max(this.widest, this.reachOf(item));
  }

  /** How many of the items within `reach` (plus their own) of `x` pass `test`. */
  count(x: number, reach: number, test: (item: T) => boolean): number {
    const span = (reach + this.widest) * (1 + 1e-6);
    let low = 0;
    let high = this.items.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.items[middle].x < x - span) low = middle + 1;
      else high = middle;
    }
    let found = 0;
    for (const item of this.unplaced) if (test(item)) found++;
    for (let i = low; i < this.items.length && this.items[i].x <= x + span; i++) {
      if (test(this.items[i])) found++;
    }
    return found;
  }
}

/** A straight stroke in model units, and the box it lies in. */
type Stroke = { x1: number; y1: number; x2: number; y2: number };
/**
 * The lines a name should not be printed across: the rails as plain segments,
 * and, in Schematic, every body's own line as a path.
 */
interface Scenery {
  strokes: Stroke[];
  bounds: { left: number; right: number; bottom: number; top: number };
  lines?: Path2D;
}

/**
 * Whether a point lies on any of these strokes drawn `width` wide, with the
 * butt ends a canvas gives an open segment.
 *
 * Asked of the canvas, through `isPointInStroke`, this was most of the cost of
 * placing the names: fifteen points a place, dozens of places a name, every
 * name on every edit, each against every rail and every hatch tick of every
 * slider. A segment is two subtractions and a dot product.
 */
function onStroke(point: Point, strokes: Stroke[], width: number): boolean {
  const half = width / 2;
  for (const s of strokes) {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const length = Math.hypot(dx, dy);
    if (length < 1e-12) continue;
    const px = point.x - s.x1;
    const py = point.y - s.y1;
    const along = (px * dx + py * dy) / length;
    if (along < 0 || along > length) continue;
    if (Math.abs(px * dy - py * dx) / length <= half) return true;
  }
  return false;
}

/**
 * Model-sized typography and clearance, chosen once per edit, carried by each
 * body in motion.
 *
 * A name is placed against everything else on the drawing, not only its own
 * body: the other names, the joint letters, the pins, the ground and slider
 * blocks, the cylinder heads, the rails and the force arrows. It sits wholly on
 * its body or wholly beside it, never across the edge, and it is always black:
 * the palette is painted light enough for black to read on every color
 * (`paintOf`).
 */
@Injectable({ providedIn: 'root' })
export class CanvasLabelsService {
  private mechanism = inject(MechanismService);
  private settings = inject(SettingsService);
  private display = inject(ObjectDisplayService);
  private drag = inject(DragStateService);
  private viewport = inject(ViewportService);
  private tabs = inject(SelectedTabService);
  private activeObj = inject(ActiveObjService, { optional: true });
  private fontRevision = -1;
  private extent = 0;
  private layoutKey = '';
  /**
   * The drawing the layout was made for, without its pose: what a layout held
   * through a gesture must still match.
   */
  private layoutDrawing = '';
  /**
   * The layout is being held through a gesture, each name carried by its body
   * from the place it was given before the press (`relayIfChanged`).
   */
  private carried = false;
  private quickKey = '';
  private placements = new Map<Link, Placement>();
  private canvas?: CanvasRenderingContext2D;
  private paths = new WeakMap<Link, { source: string; path: Path2D }>();
  private widthPerFont = new Map<string, number>();

  /**
   * The size names are written at in the drawing's own units, before any
   * screen limit: what decides whether a name turns along its body, so that
   * neither the zoom nor the style can turn it.
   */
  modelFontSize(): number {
    if (this.fontRevision !== this.mechanism.solveRevision) {
      const references = this.mechanism.mechanisms.flatMap((one) => one.joints[0] ?? []);
      const byId = new Map(references.map((joint) => [joint.id, joint]));
      const points = this.mechanism.visibleJoints().map((joint) => byId.get(joint.id) ?? joint);
      const span = (axis: 'x' | 'y') =>
        Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]));
      this.extent = points.length ? Math.max(span('x'), span('y')) : 0;
      this.fontRevision = this.mechanism.solveRevision;
    }
    // A short edge on a large drawing can make Object Size tiny. Typography
    // also considers the authored drawing's span. Neither term reads the zoom
    // or the animation pose; Fine and Schematic keep the same type.
    return Math.max(this.settings.forceScale * 0.2, this.extent / 55);
  }

  /** The size of a joint's letter, and the largest any name is drawn at. */
  fontSize(): number {
    return Math.min(Math.max(this.modelFontSize(), this.screenUnits(MIN_LABEL_PX)), this.ceiling());
  }

  /**
   * One body's name size: the drawing's, made smaller until a long name fits
   * between the pins, but never under the smallest readable size. A name that
   * still does not fit is set beside its body instead.
   */
  fontFor(link: Link, name: string): number {
    const base = this.fontSize();
    const room = labelRoom(link, this.settings.forceScale);
    if (room === undefined) return base;
    const wanted = this.textWidth(name, base);
    const fitted = wanted > room ? (base * room) / wanted : base;
    return Math.max(fitted, Math.min(base, this.screenUnits(MIN_LABEL_PX)));
  }

  /** One body's name, for a caller asking about a single body. */
  forLink(
    link: Link,
    preferred: PreferredLabel,
    marks: SliderMark[],
    cylinders: CylinderMark[] = []
  ): CanvasLabel {
    this.relayIfChanged(this.mechanism.getLinks(), preferred, marks, cylinders);
    return this.placedLabel(link, preferred);
  }

  /**
   * Every body's name for one redraw. The canvas asks this rather than
   * `forLink` once a body: the key that decides whether to lay the names out
   * again reads every body's name, so asked per body it was built once for each
   * of them, on every change-detection pass.
   */
  forLinks(
    preferred: PreferredLabel,
    marks: SliderMark[],
    cylinders: CylinderMark[] = []
  ): { link: Link; tag: CanvasLabel }[] {
    const links = this.mechanism.getLinks();
    this.relayIfChanged(links, preferred, marks, cylinders);
    const focusLink = this.activeObj?.objType === 'Link' ? this.activeObj.selectedLink : undefined;
    const visible =
      this.viewport.isPhone() && this.tabs.sheetHeight() === 'full'
        ? focusLink
          ? links.filter((link) => link === focusLink)
          : []
        : links;
    return visible.map((link) => ({ link, tag: this.placedLabel(link, preferred) }));
  }

  /** Cache key fragment when phone Full sheet narrows canvas labels to the selected link. */
  focusKey(): string {
    if (!this.viewport.isPhone() || this.tabs.sheetHeight() !== 'full') return '';
    const id = this.activeObj?.objType === 'Link' ? (this.activeObj.selectedLink?.id ?? '') : '';
    return `full:${id}`;
  }

  private relayIfChanged(
    links: Link[],
    preferred: PreferredLabel,
    marks: SliderMark[],
    cylinders: CylinderMark[]
  ): void {
    const compact = this.viewport.isPhone() || this.viewport.isTouch();
    const names = links.map((one) => this.mechanism.visibleBodyName(one));
    const drawing = `${this.settings.drawingStyle.value}/${this.settings.drawingScale}/${this.settings.isShowCOM.value}/${this.settings.isShowID.value}/${compact}/${links.map((one, i) => names[i] + this.mechanism.isPartInert(one)).join('|')}`;
    const quick = `${this.mechanism.drawingRevision}/${drawing}/${this.screenUnits(MIN_LABEL_PX)}`;
    if (quick === this.quickKey) return;
    // A drag re-solves at every pointer move, and laying every name out again
    // each time was most of a large drawing's frame -- for names that hopped
    // from one place to the next as the hand passed through poses it was not
    // stopping at. Through the gesture each name rides its body from the place
    // it had, as it does in playback, at the size it was placed at, and the
    // layout is done once the hand is up. No key is written, so the first pass
    // after the release re-lays. Held only while the drawing is the same
    // drawing: a name, a style or a body that changes lays everything out
    // again at once.
    if (
      this.drag.isPointerDown &&
      drawing === this.layoutDrawing &&
      links.every((link) => this.placements.has(link))
    ) {
      this.carried = true;
      return;
    }
    this.carried = false;
    this.quickKey = quick;
    // The zoom reaches the layout only through the sizes it sets, and those
    // move only at the screen limits. Keyed on the sizes themselves, a zoom
    // between the limits re-lays nothing.
    const sizes = links.map((one, i) => this.fontFor(one, names[i]).toPrecision(6)).join(',');
    const layout = `${this.mechanism.drawingRevision}/${drawing}/${this.fontSize()}/${sizes}`;
    if (layout === this.layoutKey) return;
    this.layoutKey = layout;
    this.layoutDrawing = drawing;
    this.arrange(links, preferred, marks, cylinders);
  }

  private placedLabel(link: Link, preferred: PreferredLabel): CanvasLabel {
    const held = this.placements.get(link);
    const tag = preferred(
      link,
      held?.font ?? this.fontFor(link, this.mechanism.visibleBodyName(link))
    );
    if (!held) return { ...tag, ink: 'black' };
    const direction = frame(link);
    // From the body's preferred place rather than its first pin: a cylinder's
    // members change length as it strokes, and so does any bar a held layout
    // is carried along through a drag.
    const fromTag = this.carried || this.mechanism.cylinderOfBar(link) !== undefined;
    const point = rotate(fromTag ? held.offset : held, direction);
    const origin = fromTag ? tag : bodyOrigin(link);
    const angle = held.turns ? held.angle - ((direction - held.frame) * 180) / Math.PI : held.angle;
    return {
      ...tag,
      ...offset(origin, point.x, point.y),
      angle: uprightAngle(angle),
      ink: 'black',
      opacity: held.suppressed && !link.showHighlight ? 0 : tag.opacity,
      outside: held.outside,
      fontSize: held.font,
      width: held.width,
      height: held.height,
    };
  }

  /** The largest a name may be, in model units, at this zoom. */
  private ceiling(): number {
    return this.screenUnits(MAX_LABEL_PX);
  }

  /**
   * A screen size in model units. The zoom is read in steps of about 4%, so a
   * wheel turn re-lays the names a handful of times rather than on every tick
   * while the size is held at one of its limits.
   */
  private screenUnits(pixels: number): number {
    const zoom = this.settings.drawingZoom;
    if (!(zoom > 0) || !Number.isFinite(zoom)) return pixels === MIN_LABEL_PX ? 0 : Infinity;
    return pixels / 2 ** (Math.round(Math.log2(zoom) * 16) / 16);
  }

  private textWidth(name: string, font: number): number {
    let perFont = this.widthPerFont.get(name);
    if (perFont === undefined) {
      this.canvas ??= this.context();
      if (this.canvas) {
        this.canvas.font = `600 100px "Helvetica Neue", Arial, sans-serif`;
        perFont = this.canvas.measureText(name).width / 100;
      }
      perFont = perFont || name.length * 0.57;
      this.widthPerFont.set(name, perFont);
    }
    return perFont * font;
  }

  private context(): CanvasRenderingContext2D | undefined {
    try {
      return document.createElement('canvas').getContext('2d') ?? undefined;
    } catch {
      return undefined;
    }
  }

  private arrange(
    links: Link[],
    preferred: PreferredLabel,
    marks: SliderMark[],
    cylinders: CylinderMark[]
  ): void {
    this.placements.clear();
    this.canvas ??= this.context();
    const canvas = this.canvas;
    if (!canvas) return;
    const scale = this.settings.drawingScale;
    const schematic = this.settings.isSchematic;
    const jointFont = this.fontSize();
    const scenery = this.scenery(links, marks);
    const furniture = this.furniture(marks, cylinders, scale);
    const pins = new AlongX(this.pins(links, scale), (pin) => pin.radius);
    const taken = new AlongX<Box>(
      this.settings.isShowID.value ? this.jointBoxes(jointFont, scale) : [],
      (other) => Math.hypot(other.width, other.height) / 2
    );
    const bodies = schematic
      ? []
      : links.map((link) => ({ link, ...this.bodyExtent(link, scale) }));
    // The most constrained first: a bar has a row of places along it, a disc
    // or plate a whole face. Placed in drawing order, a wheel could take the one
    // spot its crossing rod had, and the rod's name then landed on the wheel's.
    const order = [...links].sort(
      (a, b) =>
        Number(a.joints.length !== 2) - Number(b.joints.length !== 2) ||
        this.mechanism.visibleBodyName(b).length - this.mechanism.visibleBodyName(a).length
    );
    for (const link of order) {
      const name = this.mechanism.visibleBodyName(link);
      const font = this.fontFor(link, name);
      const tag = preferred(link, font);
      const angle = (-tag.angle * Math.PI) / 180;
      const width = this.textWidth(tag.name, font) + font * 0.3;
      const height = font * 1.4;
      const box = (point: Point): Box => ({ ...point, width, height, angle });
      const path = this.pathFor(link);
      const inside = (point: Point) => canvas.isPointInPath(path, point.x, point.y);
      // A name must still visibly belong to its body without a leader line:
      // within nine tenths of a letter height of its outline (the guard in
      // e2e/library-label-motion.mjs uses the same distance), never a distant
      // collision-free island.
      canvas.lineWidth = font * 1.8;
      const close = (point: Point) =>
        inside(point) || canvas.isPointInStroke(path, point.x, point.y);
      const nearby = [
        ...this.candidates(tag, font, scale).filter(close),
        // The farther row beside a bar can overshoot on a thin body, so it
        // answers to the same distance as everything else.
        ...this.besideBar(link, tag, width, height, scale).filter(close),
        ...this.acrossBody(link, scale).filter(inside),
      ];
      // Other bodies this name could be printed on, found by their extents
      // first so the path tests run only where they can matter.
      const reach = Math.hypot(width, height) / 2;
      const others = bodies.filter((one) => one.link !== link);
      const onAnother = (rect: Box, letters: Point[]) =>
        others.some(
          (one) =>
            rect.x + reach > one.left &&
            rect.x - reach < one.right &&
            rect.y + reach > one.bottom &&
            rect.y - reach < one.top &&
            letters.some((p) => canvas.isPointInPath(this.pathFor(one.link), p.x, p.y))
        );
      // A schematic body's own line, which its name should run beside rather
      // than along. Scored, not filtered: a disc's rim and spokes cross most of
      // its face, and a filter left a wheel's name only the places on its
      // neighbors' letters. The gap mask keeps a crossing legible.
      const ownLine = new Path2D(schematic ? this.lineFor(link) : '');
      const candidates = nearby;
      // The cheap terms first: a place that already scores worse than the best
      // so far is not worth the path tests, which are most of the cost.
      const half = Math.hypot(width, height) / 2;
      const cheapScore = (point: Point, i: number): number => {
        const rect = box(point);
        return (
          (pins.count(point.x, half, (pin) => hits(rect, pin)) +
            taken.count(point.x, half, (other) => overlaps(rect, other))) *
            10000 +
          distance(tag, point) / font +
          i * 1e-4
        );
      };
      const penalty = (point: Point, cheap: number): number => {
        const rect = box(point);
        const letters = inkPoints(rect);
        const collisions = letters.some((p) => canvas.isPointInPath(furniture, p.x, p.y)) ? 1 : 0;
        canvas.lineWidth = font * 1.1;
        // Along the text's middle row, against a band a little wider than the
        // letters are tall: a name beside its line is clear, one across it not.
        const onOwnLine =
          schematic &&
          letters.some((p, k) => k % 3 === 1 && canvas.isPointInStroke(ownLine, p.x, p.y));
        const ruled = this.ruled(rect, letters, scenery, font * 0.3, canvas);
        // Wholly on the body or wholly off it. Half on the fill and half on the
        // grid is the one placement that reads worst, so it is all but refused.
        // A schematic body is a line, which the own-line test already keeps
        // the letters off.
        const painted = schematic ? 0 : letters.filter(inside).length;
        const straddles = painted > 0 && painted < letters.length;
        const off = !schematic && painted === 0;
        // Printed over another body, a name reads as that body's. Strongly
        // penalized so labels beside short links step clear of neighboring bars.
        const covered = !schematic && onAnother(rect, letters);
        return (
          cheap +
          collisions * 10000 +
          (straddles ? 3000 : 0) +
          (onOwnLine ? 2500 : 0) +
          (ruled ? 1000 : 0) +
          (covered ? 800 : 0) +
          (off ? 12 : 0)
        );
      };
      const best = bestPlace(tag, candidates, cheapScore, penalty);
      const bestBox = box(best);
      const room = labelRoom(link, this.settings.forceScale);
      const bestCollides =
        pins.count(best.x, half, (pin) => hits(bestBox, pin)) > 0 ||
        taken.count(best.x, half, (other) => overlaps(bestBox, other)) > 0;
      const compact = this.viewport.isPhone() || this.viewport.isTouch();
      const suppressed =
        compact &&
        bestCollides &&
        (order.length >= 10 || room === undefined || width > room * 0.85);
      if (!suppressed) taken.add(bestBox);
      this.placements.set(link, {
        ...rotate({ x: best.x - bodyOrigin(link).x, y: best.y - bodyOrigin(link).y }, -frame(link)),
        offset: rotate({ x: best.x - tag.x, y: best.y - tag.y }, -frame(link)),
        angle: tag.angle,
        frame: frame(link),
        turns: bodyLabelTurns(link, tag.name, this.modelFontSize(), this.settings.forceScale),
        outside: !!tag.outside || !inside(best),
        font,
        width,
        height: font * 1.05,
        suppressed,
      });
    }
  }

  private candidates(tag: CanvasLabel, font: number, scale: number): Point[] {
    const points: Point[] = [tag];
    const angle = (-tag.angle * Math.PI) / 180;
    const push = (x: number, y: number) => {
      const delta = rotate({ x, y }, angle);
      points.push(offset(tag, delta.x, delta.y));
    };
    // Enough room for the letters beside a schematic hairline, while staying
    // within the body's text clearance even when the style is very thin.
    if (this.settings.isSchematic) {
      push(0, font * 0.75);
      push(0, -font * 0.75);
    }
    // Prefer a small move inside the body; when there is no room, clear either
    // side. Search both sides so a nearby pin or name cannot trap the label.
    for (const step of [0.8, 1.4, 2.2, 3.2]) {
      for (const sign of [1, -1]) {
        if (this.settings.isSchematic) {
          push(sign * font * step, font * 0.75);
          push(sign * font * step, -font * 0.75);
        }
        push(0, sign * (font * step + scale * 0.16));
        push(sign * font * step, 0);
        push(sign * font * step, font * step);
        push(sign * font * step, -font * step);
      }
    }
    return points;
  }

  /**
   * Places alongside a bar, one small gap clear of its edge, at the middle and
   * at points along it: where a name goes when it does not fit on the bar, or
   * when a block or another name holds the middle.
   */
  private besideBar(
    link: Link,
    tag: CanvasLabel,
    width: number,
    height: number,
    scale: number
  ): Point[] {
    if (link.joints.length !== 2 || (link instanceof RealLink && link.isCircle)) return [];
    const [a, b] = link.joints;
    const length = distance(a, b);
    if (length < 1e-9) return [];
    const axis = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const normal = { x: -axis.y, y: axis.x };
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const half = this.settings.isSchematic ? scale * 0.03 : barHalfWidth(scale);
    // The letters are about a font tall, inside a padded box of 1.4: three
    // quarters of a font from the edge leaves a quarter-font gap to the glyphs.
    const across = half + (height / 1.4) * 0.75;
    // Even when a bar is shorter than its name (e.g. "Luffing crank" on KG),
    // allow sliding along the bar so the label can steer clear of neighboring
    // pins and joint letters instead of getting trapped dead-center.
    const reach = Math.max(length * 0.45, (length - width) / 2);
    const points: Point[] = [];
    for (const dist of [across, across * 1.38]) {
      for (const t of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1]) {
        for (const side of [1, -1]) {
          const along = t * reach;
          points.push({
            x: middle.x + axis.x * along + normal.x * side * dist,
            y: middle.y + axis.y * along + normal.y * side * dist,
          });
        }
      }
    }
    // The bar's name can sit nowhere but along it, so these are only useful
    // when the text runs the bar's way.
    const turned = Math.abs(Math.sin((-tag.angle * Math.PI) / 180 - Math.atan2(axis.y, axis.x)));
    return turned < 0.05 ? points : [];
  }

  /**
   * Places spread over a disc or a plate, for when its middle is taken by its
   * pivot, the pivot's letter and the ground glyph under it. A bar has its own
   * row of places along it (`besideBar`).
   */
  private acrossBody(link: Link, scale: number): Point[] {
    if (link.joints.length === 2 && !(link instanceof RealLink && link.isCircle)) return [];
    const { left, right, bottom, top } = this.bodyExtent(link, scale);
    const points: Point[] = [];
    for (const u of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      for (const v of [0.2, 0.35, 0.5, 0.65, 0.8]) {
        points.push({ x: left + (right - left) * u, y: bottom + (top - bottom) * v });
      }
    }
    return points;
  }

  /** A body's extent, from its joints and, for a disc, its rim. */
  private bodyExtent(link: Link, scale: number) {
    const points: Point[] = [...link.joints];
    const center = link instanceof RealLink && link.isCircle ? link.discCenter() : undefined;
    if (center) {
      const radius = Math.max(...link.joints.map((joint) => distance(joint, center)));
      points.push(
        { x: center.x - radius, y: center.y - radius },
        { x: center.x + radius, y: center.y + radius }
      );
    }
    const pad = barHalfWidth(scale);
    return {
      left: Math.min(...points.map((p) => p.x)) - pad,
      right: Math.max(...points.map((p) => p.x)) + pad,
      bottom: Math.min(...points.map((p) => p.y)) - pad,
      top: Math.max(...points.map((p) => p.y)) + pad,
    };
  }

  /** The pins, the center-of-mass marks and the force arrows, as discs to keep clear of. */
  private pins(links: Link[], scale: number): Obstacle[] {
    const pins: Obstacle[] = this.mechanism.visibleJoints().map((joint) => ({
      x: joint.x,
      y: joint.y,
      radius:
        scale *
        (joint instanceof PrisJoint
          ? 0.62
          : joint instanceof RealJoint && joint.input
            ? 0.44
            : 0.19),
    }));
    if (this.settings.isShowCOM.value) {
      for (const link of links) {
        if (link instanceof RealLink && link.mass > 0)
          pins.push({ x: link.CoM.x, y: link.CoM.y, radius: scale * 0.15 });
      }
    }
    for (const force of this.mechanism.forces) {
      for (let i = 0; i <= 24; i++) {
        pins.push({
          x: force.startCoord.x + ((force.endCoord.x - force.startCoord.x) * i) / 24,
          y: force.startCoord.y + ((force.endCoord.y - force.startCoord.y) * i) / 24,
          radius: this.settings.forceScale * (i >= 20 ? 0.2 : 0.1),
        });
      }
    }
    return pins;
  }

  /**
   * The solid marks a name must not be printed on: slider blocks, cylinder
   * heads, and the ground and input glyphs, which are drawn from one image at
   * `drawingScale * 1.2` below or around their pin.
   */
  private furniture(marks: SliderMark[], cylinders: CylinderMark[], scale: number): Path2D {
    const path = new Path2D();
    const at = (mark: { x: number; y: number; rotation: number }) =>
      new DOMMatrix().translate(mark.x, mark.y).rotate(mark.rotation);
    for (const mark of marks) if (mark.block) path.addPath(new Path2D(mark.block), at(mark));
    for (const cyl of cylinders) {
      const block = this.settings.isSchematic ? cyl.sealBlock : cyl.block;
      if (block) path.addPath(new Path2D(block), at(cyl));
    }
    for (const joint of this.mechanism.visibleJoints()) {
      if (!(joint instanceof RealJoint) || !joint.ground || joint instanceof PrisJoint) continue;
      // The input glyph wraps its pin; the ground glyph hangs below it.
      const top = joint.input ? 0.52 : 0;
      const bottom = joint.input ? -0.68 : -0.78;
      path.rect(
        joint.x - 0.6 * scale,
        joint.y + bottom * scale,
        1.2 * scale,
        (top - bottom) * scale
      );
    }
    return path;
  }

  private jointBoxes(font: number, scale: number): Box[] {
    return this.mechanism.visibleJoints().map((joint: Joint) => {
      // Where the canvas draws the letter (`jointTagAnchor`): a cylinder's seal
      // clears the barrel along its normal rather than taking an open sector.
      const sealed = this.mechanism.cylinderAt(joint);
      const ref = this.mechanism.mechanismContaining(joint)?.joints[0];
      const delta =
        sealed && sealed.seal.id === joint.id
          ? cylinderLabelOffset(
              { x: sealed.mountB.x - sealed.mountA.x, y: sealed.mountB.y - sealed.mountA.y },
              0.15 * scale
            )
          : jointLabelOffset(joint, font, scale, ref);
      return {
        ...offset(joint, delta.x, delta.y),
        width: font * 0.9 * Math.max(1, joint.name.length) + font * 0.25,
        height: font * 1.35,
        angle: 0,
      };
    });
  }

  private jointCullKey = '';
  private clearJointIds = new Set<string>();

  /**
   * Suppress colliding non-priority joint letters on dense mechanisms (>= 8
   * joints) so multi-bar linkages like Running Horse remain readable when zoomed
   * out on phone and tablet viewports. Desktop keeps every joint name, and a
   * hovered or selected joint is never hidden.
   */
  isJointLabelClear(joint: Joint, selectedId = ''): boolean {
    if (joint.showHighlight || joint.id === selectedId) return true;
    const phone = this.viewport.isPhone();
    const compact = phone || this.viewport.isTouch();
    if (!compact) return true;
    if (phone && this.tabs.sheetHeight() === 'full') {
      return false;
    }
    const joints = this.mechanism.visibleJoints();
    if (joints.length < 8) return true;
    const font = this.fontSize();
    const scale = this.settings.drawingScale;
    const key = `${this.mechanism.drawingRevision}|${this.mechanism.mechanismTimeStep}|${font.toFixed(3)}|${selectedId}|${phone}`;
    if (key !== this.jointCullKey) {
      this.jointCullKey = key;
      const keep = new Set<string>();
      const dense = joints.length >= 12;
      const minDist = phone ? font * (dense ? 1.55 : 1.45) : font * (dense ? 1.3 : 1.15);
      const accepted: Point[] = [];
      const rank = (j: Joint): number => {
        if (j.id === selectedId || j.showHighlight) return 0;
        if (j instanceof RealJoint && (j.input || j.ground)) return 1;
        return 2;
      };
      const ordered = [...joints].sort((a, b) => rank(a) - rank(b));
      for (const j of ordered) {
        const sealed = this.mechanism.cylinderAt(j);
        const ref = this.mechanism.mechanismContaining(j)?.joints[0];
        const delta =
          sealed && sealed.seal.id === j.id
            ? cylinderLabelOffset(
                { x: sealed.mountB.x - sealed.mountA.x, y: sealed.mountB.y - sealed.mountA.y },
                0.15 * scale
              )
            : jointLabelOffset(j, font, scale, ref);
        const at = offset(j, delta.x, delta.y);
        const collides = accepted.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < minDist);
        if (rank(j) === 0 || !collides) {
          keep.add(j.id);
          accepted.push(at);
        }
      }
      this.clearJointIds = keep;
    }
    return this.clearJointIds.has(joint.id);
  }

  private pathFor(link: Link): Path2D {
    const source = this.display.path(link);
    let held = this.paths.get(link);
    if (held?.source !== source) {
      held = { source, path: new Path2D(source) };
      this.paths.set(link, held);
    }
    return held.path;
  }

  /** Lines a name should not be printed across: the rails, and in Schematic every body. */
  private scenery(links: Link[], marks: SliderMark[]): Scenery {
    const strokes: Stroke[] = [];
    for (const mark of marks) {
      const rails = mark.rails;
      if (!rails) continue;
      const turn = (rails.rotation * Math.PI) / 180;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const place = (x: number, y: number) => ({
        x: rails.x + x * cos - y * sin,
        y: rails.y + x * sin + y * cos,
      });
      for (const s of [...rails.rails, ...rails.dashedRails, ...rails.ticks]) {
        const a = place(s.x1, s.y1);
        const b = place(s.x2, s.y2);
        strokes.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    }
    const xs = strokes.flatMap((s) => [s.x1, s.x2]);
    const ys = strokes.flatMap((s) => [s.y1, s.y2]);
    const bounds = strokes.length
      ? {
          left: Math.min(...xs),
          right: Math.max(...xs),
          bottom: Math.min(...ys),
          top: Math.max(...ys),
        }
      : { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
    if (!this.settings.isSchematic) return { strokes, bounds };
    const lines = new Path2D();
    for (const link of links) lines.addPath(new Path2D(this.lineFor(link)));
    return { strokes, bounds, lines };
  }

  /** Whether any of a name's letters falls across the scenery's lines. */
  private ruled(
    rect: Box,
    letters: Point[],
    scenery: Scenery,
    width: number,
    canvas: CanvasRenderingContext2D
  ): boolean {
    const reach = Math.hypot(rect.width, rect.height) / 2 + width;
    const { left, right, bottom, top } = scenery.bounds;
    const nearRails =
      rect.x + reach >= left &&
      rect.x - reach <= right &&
      rect.y + reach >= bottom &&
      rect.y - reach <= top;
    if (nearRails) {
      // Only the strokes that come within reach of this name at all.
      const near = scenery.strokes.filter(
        (s) =>
          Math.max(s.x1, s.x2) >= rect.x - reach &&
          Math.min(s.x1, s.x2) <= rect.x + reach &&
          Math.max(s.y1, s.y2) >= rect.y - reach &&
          Math.min(s.y1, s.y2) <= rect.y + reach
      );
      if (near.length && letters.some((p) => onStroke(p, near, width))) return true;
    }
    const lines = scenery.lines;
    if (!lines) return false;
    canvas.lineWidth = width;
    return letters.some((p) => canvas.isPointInStroke(lines, p.x, p.y));
  }

  private lineFor(link: Link): string {
    if (link instanceof RealLink && link.subset.length)
      return link.subset.map((part) => this.lineFor(part)).join(' ');
    const cylinder = this.mechanism.cylinderOfBar(link);
    if (!cylinder) return this.display.skeleton(link);
    const barrel = cylinder.barrel.id === link.id;
    const from = barrel ? cylinder.mountA : cylinder.seal;
    const to = barrel ? cylinder.seal : cylinder.mountB;
    return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
  }
}
