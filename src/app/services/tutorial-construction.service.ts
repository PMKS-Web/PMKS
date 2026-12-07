import { Injectable, inject } from '@angular/core';
import { Coord } from '../model/coord';
import { Joint, PrisJoint, RealJoint } from '../model/joint';
import { Link, bodiesUnder } from '../model/link';
import { MODEL_SCALE } from '../model/render-scale';
import { plainLinks, progressFor } from '../model/tutorial-steps';
import { partRef } from '../model/selection';
import { BuildStep, TutorialBuild } from '../model/tutorial-lessons/builds';
import {
  BuildProgress,
  buildLink,
  progressOfBuild,
  slotOn,
} from '../model/tutorial-lessons/build-progress';
import { ActiveObjService } from './active-obj.service';
import { MechanismService } from './mechanism.service';
import { MultiEditService } from './multi-edit.service';
import { JointTypeService } from './joint-type.service';
import { SvgGridService } from './svg-grid.service';
import { ViewportService } from './viewport.service';
import { freeCanvasRect } from './view-framing';

@Injectable({ providedIn: 'root' })
export class TutorialConstructionService {
  private readonly mechanism = inject(MechanismService);
  private readonly selection = inject(ActiveObjService);
  private readonly multiEdit = inject(MultiEditService);
  private readonly jointTypes = inject(JointTypeService);
  private readonly grid = inject(SvgGridService);
  private readonly viewport = inject(ViewportService);

  private held?: { revision: number; build: TutorialBuild; progress: BuildProgress };

  private get links() {
    const members = new Set(
      this.mechanism.sealedStructures().flatMap(({ barrel, rod }) => [barrel, rod])
    );
    return bodiesUnder(this.mechanism.links).filter(
      (link) => !link.subset.length && !members.has(link)
    );
  }

  progress(build: TutorialBuild): BuildProgress {
    const revision = this.mechanism.cylinderRevision;
    if (this.held?.revision === revision && this.held.build === build) return this.held.progress;
    const progress = progressOfBuild(build, this.links, this.mechanism.sealedStructures(), (leaf) =>
      this.mechanism.rootLinkOwning(leaf)
    );
    this.held = { revision, build, progress };
    return progress;
  }

  hasBuildSlot(joint: PrisJoint, progress: BuildProgress): boolean {
    const { C: a, D: b } = progress.joints;
    const leaf = buildLink(this.links, a, b);
    return slotOn(joint, leaf && this.mechanism.rootLinkOwning(leaf), a, b);
  }

  buildTarget(step: BuildStep | undefined, { joints }: BuildProgress): RealJoint | undefined {
    if (!step || step.action === 'bar' || step.fromBar) return undefined;
    const joint = joints[step.at];
    if (step.action !== 'ground' || !joint?.ground) return joint;
    const other = joints[step.groundTogether!];
    return other?.ground ? joints[step.horizontalSlot ?? step.at] : other;
  }

  label(progress: BuildProgress, role: string): string {
    const { joints } = progress;
    if (role.length === 2) {
      const [a, b] = role;
      return buildLink(this.links, joints[a], joints[b])?.name ?? role;
    }
    return joints[role]?.name ?? role;
  }

  // Fit suggested placements to the student's first link, including its rotation.
  private point(build: TutorialBuild, id: string, progress: BuildProgress): Coord {
    const [x, y] = build.points[id];
    const { A: a, B: b } = progress.joints;
    if (a && b) {
      const [ax, ay] = build.points['A'];
      const [bx, by] = build.points['B'];
      const dx = bx - ax;
      const dy = by - ay;
      const length2 = dx * dx + dy * dy;
      const re = ((b.x - a.x) * dx + (b.y - a.y) * dy) / length2;
      const im = ((b.y - a.y) * dx - (b.x - a.x) * dy) / length2;
      return new Coord(a.x + re * (x - ax) - im * (y - ay), a.y + im * (x - ax) + re * (y - ay));
    }
    const box = freeCanvasRect(document.getElementById('canvas')!);
    const scale = Math.min(box.width / 7, box.height / 5);
    return this.grid.screenToModelFromXY(
      box.x + box.width / 2 + x * scale,
      box.y + box.height / 2 - (y - 1) * scale
    );
  }

  assist(build: TutorialBuild, step: BuildStep): void {
    this.mechanism.rewindToStart();
    const progress = this.progress(build);
    if (progress.correction) return;
    const joint = progress.joints[step.at];
    if (joint) this.selection.updateSelectedObj(joint);
    switch (step.action) {
      case 'bar':
        if (!this.mechanism.links.length) this.grid.updateObjectScale();
        this.mechanism.addBar(
          this.point(build, step.at, progress),
          this.point(build, step.to!, progress)
        );
        break;
      case 'attach': {
        if (!joint) break;
        const target = this.point(build, step.to!, progress);
        this.mechanism.addBarFrom(
          joint,
          build.id === 'saw' ? new Coord(target.x, joint.y) : target
        );
        break;
      }
      case 'ground':
        this.groundPair(step, progress);
        break;
      case 'input':
        if (joint) this.mechanism.adjustInput();
        break;
      case 'slider':
        if (joint) this.jointTypes.set(joint, 'pin-in-slot');
        break;
      case 'prismatic':
        if (joint) this.jointTypes.set(joint, 'prismatic');
        break;
      case 'weld':
        if (joint) this.jointTypes.set(joint, 'welded');
        break;
      case 'cylinder':
        this.attachCylinder(build, step, progress);
        break;
      case 'slot': {
        const { C: a, D: b } = progress.joints;
        const leaf = buildLink(this.links, a, b);
        const carrier = leaf && this.mechanism.rootLinkOwning(leaf);
        if (!joint || !carrier || !a || !b) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const along = Math.min(
          0.9,
          Math.max(0.1, ((joint.x - a.x) * dx + (joint.y - a.y) * dy) / (dx * dx + dy * dy))
        );
        this.mechanism.batched(() => {
          if (joint instanceof PrisJoint && slotOn(joint, carrier, a, b)) {
            this.jointTypes.set(joint, 'pin-in-slot');
            return;
          }
          if (
            !this.mechanism.cutSlotOn(joint, {
              carrier,
              a,
              b,
              x: a.x + along * dx,
              y: a.y + along * dy,
            })
          )
            return;
          const slider = this.mechanism.sliderFor(
            this.mechanism.joints.find((live) => live.id === joint.id)
          );
          if (slider && !slider.rotates) this.jointTypes.set(slider, 'pin-in-slot');
          this.mechanism.save();
        });
        break;
      }
    }
  }

  private groundPair(step: BuildStep, progress: BuildProgress): void {
    const joints = [progress.joints[step.at], progress.joints[step.groundTogether!]];
    if (!joints.every((joint): joint is RealJoint => joint instanceof RealJoint)) return;
    this.mechanism.batched(() => {
      this.multiEdit.setGrounded(joints.map(partRef), true);
      const slider = step.horizontalSlot && progress.joints[step.horizontalSlot];
      if (slider instanceof PrisJoint && slider.ground && slider.angle_rad !== 0) {
        slider.angle_rad = 0;
        this.mechanism.updateMechanism(true);
      }
    });
  }

  private attachCylinder(build: TutorialBuild, step: BuildStep, progress: BuildProgress): void {
    const base = this.point(build, step.to!, progress);
    const joint = progress.joints[step.at];
    if (!step.fromBar) {
      if (joint) this.mechanism.createCylinderFromGesture({ at: joint, joint }, { at: base });
      return;
    }
    const { A: a, B: b } = progress.joints;
    const link = buildLink(this.links, a, b);
    if (!link || !a || !b) return;
    const middle = this.point(build, step.at, progress);
    const tolerance = Math.hypot(a.x - b.x, a.y - b.y) * 0.06;
    const existing = link.joints.find(
      (pin): pin is RealJoint =>
        pin instanceof RealJoint &&
        pin !== a &&
        pin !== b &&
        Math.hypot(pin.x - middle.x, pin.y - middle.y) <= tolerance
    );
    this.mechanism.createCylinderFromGesture(
      existing ? { at: existing, joint: existing } : { at: middle, link },
      { at: base }
    );
  }

  assistFourBar(step: number): void {
    switch (step) {
      case 1:
        this.drawFirstBar();
        break;
      case 2:
        this.extendChain();
        break;
      case 3:
        this.groundEnds();
        break;
      case 4:
        this.driveIt();
        break;
    }
  }

  /**
   * The canonical four-bar, in the student's own length units.
   *
   * A crank-rocker rather than any four points that close: ground 4, crank 1,
   * coupler 3.5, rocker 3 satisfies Grashof with the crank adjacent to ground,
   * so the input turns all the way round and the mechanism actually plays. A
   * triple rocker would stall halfway through step five.
   */
  private static readonly FOUR_BAR = {
    a: new Coord(-2, 0),
    b: new Coord(-2, 1),
    c: new Coord(0.99, 2.82),
    d: new Coord(2, 0),
  };

  /**
   * Where the canonical shape goes: inside what the student is already looking
   * at, rather than wherever its own coordinates happen to fall.
   *
   * Building at fixed model coordinates and then reframing onto them is the
   * obvious alternative, and it is wrong twice over: it moves the view out from
   * under someone who had panned somewhere deliberately, and the zoom it lands
   * on leaves the parts drawn far larger than the grid squares -- which the app
   * notices and warns about. Placing it in view instead means the same thing
   * happens as when a bar is drawn by hand: it is already where you are
   * looking, and nothing has to move.
   */
  private placeInView(): (point: Coord) => Coord {
    const { a, b, c, d } = TutorialConstructionService.FOUR_BAR;
    const xs = [a.x, b.x, c.x, d.x];
    const ys = [a.y, b.y, c.y, d.y];
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    const middle = new Coord(
      (Math.max(...xs) + Math.min(...xs)) / 2,
      (Math.max(...ys) + Math.min(...ys)) / 2
    );

    const view = this.visibleRect();
    // Most of the clear space, leaving a margin so the finished four-bar reads
    // as a drawing on a grid rather than as a full-bleed diagram. Two thirds
    // rather than a half because the clear space is what is left between the
    // panels, and on a narrow window that is a strip a few hundred pixels wide
    // -- half of which is a mechanism too small to right-click accurately.
    const scale = Math.min((view.width * 0.66) / spanX, (view.height * 0.6) / spanY);
    return (point: Coord) =>
      new Coord(view.x + (point.x - middle.x) * scale, view.y + (point.y - middle.y) * scale);
  }

  /**
   * The middle of the *clear* canvas, and how much of the model it is showing.
   *
   * Not the whole canvas: the panels float over it, and a joint underneath one
   * cannot be right-clicked at all — which matters here more than anywhere,
   * because the tutorial goes on to ring one joint and tell the student to
   * right-click it by name.
   *
   * The room taken is the strip between the left panel and the drawer, and only
   * that. Two earlier attempts were worse: the whole canvas, which is the one
   * rectangle guaranteed to put a joint under a panel; and the largest of
   * beside-or-below, which on a narrow window chose the space below the panel
   * and was right until the panel grew into it a step later.
   */
  private visibleRect(): { x: number; y: number; width: number; height: number } {
    const canvas = document.getElementById('canvas');
    const box = canvas?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) {
      // No canvas to ask -- a test harness, or a call before the view exists.
      // The default view is centered on the origin and about twenty units wide.
      return { x: 0, y: 0, width: 20 * MODEL_SCALE, height: 12 * MODEL_SCALE };
    }

    const gap = 16;
    const leftPanel = onScreen('app-left-tabs .panel');
    const drawer = onScreen('#rightPanel');
    const strip = onScreen('.topStrip');
    const underneath = [
      onScreen('#bottomBar'),
      onScreen('.playbackRow'),
      onScreen('.sheetHandle'),
    ].filter((one): one is DOMRect => one !== undefined);

    const ceiling = strip ? Math.max(box.top, strip.bottom + gap) : box.top;
    const floor = underneath.reduce((low, one) => Math.min(low, one.top - gap), box.bottom);
    const rightWall = drawer ? Math.min(box.right, drawer.left - gap) : box.right;

    // Beside the left panel, never below it. The panel's right edge is fixed —
    // it is a column of known width — but its height is not: it is a short help
    // card on an empty grid and two and a half times that once a joint is
    // selected, which is exactly what step three does on the way to step four.
    // Room measured below it is room the panel takes back a moment later, and
    // the joint the tutorial rings ends up underneath after all.
    const beside = {
      left: leftPanel ? Math.max(box.left, leftPanel.right + gap) : box.left,
      right: rightWall,
      top: ceiling,
      bottom: floor,
    };

    // Enough to draw a four-bar whose two ground joints can be told apart and
    // hit separately. Below this the window is narrower than the app's own
    // chrome and there is no honest answer -- the canvas at least keeps the
    // mechanism where the view is looking.
    const MIN_CLEAR = 90;
    const fits = (
      room: { left: number; right: number; top: number; bottom: number },
      tall = MIN_CLEAR
    ) => room.right - room.left >= MIN_CLEAR && room.bottom - room.top >= tall;

    // On a phone the drawer is a card across the whole width, so there is no
    // room beside it -- and falling back to the whole canvas built the
    // four-bar under the very card that names its joints. Under the card is
    // the other clear strip. It is short, so it is held to less height than
    // the side strip: a four-bar is wider than it is tall.
    const below = drawer
      ? {
          left: leftPanel && !this.viewport.isPhone() ? beside.left : box.left,
          right: box.right,
          top: Math.max(ceiling, drawer.bottom + gap),
          bottom: floor,
        }
      : undefined;
    const best = fits(beside)
      ? beside
      : below && fits(below, this.viewport.isPhone() ? 40 : MIN_CLEAR / 1.5)
        ? below
        : { left: box.left, right: box.right, top: box.top, bottom: box.bottom };

    const from = this.grid.screenToModelFromXY(best.left, best.top);
    const to = this.grid.screenToModelFromXY(best.right, best.bottom);
    return {
      x: (from.x + to.x) / 2,
      y: (from.y + to.y) / 2,
      width: Math.abs(to.x - from.x),
      height: Math.abs(to.y - from.y),
    };
  }

  private drawFirstBar(): void {
    // The app's own rule for a first part: object scale is taken from the zoom
    // the student is at, and it has to be settled before anything is drawn,
    // because every part is sized from it.
    if (this.mechanism.links.length === 0) this.grid.updateObjectScale();
    const place = this.placeInView();
    const { a, b } = TutorialConstructionService.FOUR_BAR;
    this.mechanism.addBar(place(a), place(b));
  }

  /**
   * Extend whatever bar is there, rather than the one the tutorial would have
   * drawn.
   *
   * The remaining two points are placed through the similarity that carries
   * the canonical first bar onto the student's actual one, so a bar drawn
   * longer, shorter or at an angle still finishes as the same crank-rocker.
   */
  private extendChain(): void {
    const { a, b, c, d } = TutorialConstructionService.FOUR_BAR;
    // Extend the biggest piece of chain there is, from its own first bar. The
    // first bar in the drawing is not necessarily on it: a student who drew
    // two bars that do not touch has two pieces, and extending from the
    // newest free end of the whole drawing put both new bars on the second
    // piece -- the second exactly on top of the first's far end, a bar of no
    // length.
    const piece = largestPiece(plainLinks(this.mechanism.joints, this.mechanism.links));
    if (!piece) return;
    const first = piece.links[0];
    const [from, to] = real(first.joints);
    if (!from || !to) return;
    const map = similarity(a, b, coordOf(from), coordOf(to));

    // Until the step is *done*, not one bar per press: the button offers to
    // make the move the card is asking for, and the card is asking for a chain
    // of three.
    if (piece.links.length === 1) {
      const middle = this.mechanism.addBarFrom(to, map(c));
      const newest = middle ? real(middle.joints).find((joint) => joint !== to) : undefined;
      if (newest) this.mechanism.addBarFrom(newest, map(d));
      return;
    }
    // Two bars already joined: one more, from whichever free end is not the
    // first bar's, so the chain grows away from where it started.
    const ends = piece.joints.filter((joint) => joint.links.length === 1);
    const anchor = ends.find((joint) => !first.joints.includes(joint)) ?? ends[0];
    if (anchor) this.mechanism.addBarFrom(anchor, clearOf(map(d), piece.joints));
  }

  private groundEnds(): void {
    // Until the step is satisfied, rather than a fixed two passes. `toggleGround`
    // is a toggle: on a drawing that already had one end grounded, the first
    // pass finished the step and the second one took the *next* step's target
    // -- an already-grounded joint -- and un-grounded it. The two canceled, and
    // from the outside the button did nothing at all.
    //
    // One at a time and through the panel's own call, which resolves sliders and
    // rebuilds, so the ends are re-read between passes.
    for (let guard = 0; guard < 4; guard++) {
      const { step, target } = progressFor(this.mechanism.joints, this.mechanism.links);
      if (step !== 3 || !target) return;
      this.selection.updateSelectedObj(target);
      this.mechanism.toggleGround();
    }
  }

  private driveIt(): void {
    const { target } = progressFor(this.mechanism.joints, this.mechanism.links);
    if (!target) return;
    this.selection.updateSelectedObj(target);
    this.mechanism.adjustInput();
  }
}

/**
 * The similarity taking one segment onto another: rotate, scale, translate.
 *
 * Angles and length ratios survive it, which is the whole reason it is used
 * here -- the four-bar stays the four-bar whatever bar the student drew.
 */
function similarity(fromA: Coord, fromB: Coord, toA: Coord, toB: Coord): (point: Coord) => Coord {
  const source = { x: fromB.x - fromA.x, y: fromB.y - fromA.y };
  const target = { x: toB.x - toA.x, y: toB.y - toA.y };
  const denominator = source.x * source.x + source.y * source.y;
  if (denominator === 0) return () => new Coord(toA.x, toA.y);
  // The complex quotient target/source: one number carrying both the rotation
  // and the scale.
  const scaleX = (target.x * source.x + target.y * source.y) / denominator;
  const scaleY = (target.y * source.x - target.x * source.y) / denominator;
  return (point: Coord) => {
    const dx = point.x - fromA.x;
    const dy = point.y - fromA.y;
    return new Coord(toA.x + scaleX * dx - scaleY * dy, toA.y + scaleY * dx + scaleX * dy);
  };
}

const real = (joints: Joint[]): RealJoint[] =>
  joints.filter((joint): joint is RealJoint => joint instanceof RealJoint);

const coordOf = (joint: RealJoint): Coord => new Coord(joint.x, joint.y);

/**
 * The connected piece of the drawing with the most links, oldest link first,
 * and its joints. Ties go to the piece holding the oldest link.
 */
function largestPiece(links: Link[]): { links: Link[]; joints: RealJoint[] } | undefined {
  const seen = new Set<Link>();
  let best: Link[] | undefined;
  for (const start of links) {
    if (seen.has(start)) continue;
    const piece = new Set<Link>([start]);
    const queue = [start];
    while (queue.length > 0) {
      for (const joint of real(queue.pop()!.joints)) {
        for (const next of joint.links) {
          // Only through the links asked about: two bars joined by a cylinder
          // are two pieces, or the step is handed one bar too few.
          if (links.includes(next) && !piece.has(next)) {
            piece.add(next);
            queue.push(next);
          }
        }
      }
    }
    piece.forEach((link) => seen.add(link));
    if (!best || piece.size > best.length) best = links.filter((link) => piece.has(link));
  }
  if (!best) return undefined;
  const joints = new Set<RealJoint>();
  best.forEach((link) => real(link.joints).forEach((joint) => joints.add(joint)));
  return { links: best, joints: [...joints] };
}

/**
 * A point nudged off any joint it would land on. A bar ending on an existing
 * joint is a bar of no length or a merge nobody asked for, and the similarity
 * puts the last point exactly on one whenever the student's own second bar
 * already went where the tutorial's would have.
 */
function clearOf(point: Coord, joints: RealJoint[]): Coord {
  const span = joints.reduce(
    (most, joint) => Math.max(most, Math.hypot(joint.x - point.x, joint.y - point.y)),
    0
  );
  const near = span * 0.05;
  const crowded = joints.some((joint) => Math.hypot(joint.x - point.x, joint.y - point.y) < near);
  return crowded ? new Coord(point.x + span * 0.3, point.y) : point;
}

/** An element's box, if it is actually taking up room on screen. */
function onScreen(selector: string): DOMRect | undefined {
  const element = document.querySelector(selector);
  if (!element) return undefined;
  const box = element.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return undefined;
  // A closed drawer keeps its box and is parked off the edge with
  // `visibility: hidden`; it is not in the way and must not be treated as if
  // it were.
  return getComputedStyle(element).visibility === 'hidden' ? undefined : box;
}
