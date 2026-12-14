import { Injectable, inject } from '@angular/core';
import { Coord } from '../model/coord';
import { Joint, PrisJoint, RealJoint } from '../model/joint';
import { bodiesUnder } from '../model/link';
import { MODEL_SCALE } from '../model/render-scale';
import type { DrawingTask, Lesson, Role, TaskSpec } from '../model/tutorials/lesson';
import { linkBetween, slotOn, type Roles } from '../model/tutorials/lesson-progress';
import { ActiveObjService } from './active-obj.service';
import { MechanismService } from './mechanism.service';
import { JointTypeService } from './joint-type.service';
import { SvgGridService } from './svg-grid.service';
import { ViewportService } from './viewport.service';

/**
 * Do This Step For Me: one task of a lesson, made through the same service
 * calls the Edit panel uses, so what lands is what the learner would have
 * made and is undone the usual way.
 *
 * New parts go where the lesson's canonical build puts them, carried onto the
 * learner's own joints by a similarity (`placement`), so a first link drawn
 * longer, shorter or at an angle still finishes as the lesson's mechanism.
 */
@Injectable({ providedIn: 'root' })
export class TutorialConstructionService {
  private readonly mechanism = inject(MechanismService);
  private readonly selection = inject(ActiveObjService);
  private readonly jointTypes = inject(JointTypeService);
  private readonly grid = inject(SvgGridService);
  private readonly viewport = inject(ViewportService);

  private get links() {
    const members = new Set(
      this.mechanism.sealedStructures().flatMap(({ barrel, rod }) => [barrel, rod])
    );
    return bodiesUnder(this.mechanism.links).filter(
      (link) => !link.subset.length && !members.has(link)
    );
  }

  assist(lesson: Lesson, task: TaskSpec, roles: Roles): void {
    this.perform(lesson, task, roles);
    this.keepInView();
  }

  /**
   * The lesson's shape is carried at the scale of the learner's own first
   * link, so a long first link can carry the next joints under the card. When
   * it has, the view widens to the drawing rather than leaving a part where
   * it cannot be clicked.
   */
  private keepInView(): void {
    const view = this.visibleRect();
    const outside = this.mechanism
      .visibleJoints()
      .some(
        (joint) =>
          Math.abs(joint.x - view.x) > view.width / 2 ||
          Math.abs(joint.y - view.y) > view.height / 2
      );
    if (outside) this.grid.scaleToFitLinkage();
  }

  private perform(lesson: Lesson, task: TaskSpec, roles: Roles): void {
    this.mechanism.rewindToStart();
    const drawing = task as DrawingTask;
    const joint = 'at' in drawing ? roles[drawing.at] : undefined;
    if (joint && drawing.kind !== 'ground') this.selection.updateSelectedObj(joint);
    const place = this.placement(lesson, roles);
    switch (drawing.kind) {
      case 'add-link':
        if (!this.mechanism.links.length) this.grid.updateObjectScale();
        this.mechanism.addBar(place(drawing.at), place(drawing.to));
        return;
      case 'attach-link': {
        if (!joint) return;
        const end = place(drawing.to);
        this.mechanism.addBarFrom(joint, clearOf(end, this.realJoints()));
        return;
      }
      case 'ground':
        if (!joint || joint.ground) return;
        this.selection.updateSelectedObj(joint);
        this.mechanism.batched(() => {
          this.mechanism.toggleGround();
          // A slot grounded along the lesson's level line, as the lesson draws it.
          const slider = this.mechanism.sliderFor(joint);
          if (slider instanceof PrisJoint && slider.ground && slider.angle_rad !== 0) {
            slider.angle_rad = 0;
            this.mechanism.updateMechanism(true);
          }
        });
        return;
      case 'input':
        if (!joint || joint.input) return;
        this.mechanism.adjustInput();
        return;
      case 'joint-type':
        if (joint) this.jointTypes.set(joint, drawing.type);
        return;
      case 'place-in-slot':
        this.placeInSlot(joint, roles[drawing.on[0]], roles[drawing.on[1]]);
        return;
      case 'attach-cylinder':
        if (joint)
          this.mechanism.createCylinderFromGesture({ at: joint, joint }, { at: place(drawing.to) });
        return;
      case 'tracer':
      case 'force': {
        const link = linkBetween(this.links, roles[drawing.on[0]], roles[drawing.on[1]]);
        if (!link) return;
        this.selection.updateSelectedObj(link);
        if (drawing.kind === 'tracer') this.mechanism.addJointAtCOM();
        else this.mechanism.createForceAtCOM();
        return;
      }
      case 'flip-force':
      case 'double-load': {
        const link = linkBetween(this.links, roles[drawing.on[0]], roles[drawing.on[1]]);
        const force = this.mechanism.forces.find((one) => one.link === link);
        if (!force) return;
        this.selection.updateSelectedObj(force);
        if (drawing.kind === 'flip-force') {
          if (force.arrowOutward) this.mechanism.changeForceDirection();
          return;
        }
        force.setMagnitude(2);
        this.mechanism.updateMechanism(true);
        this.mechanism.onMechUpdateState.next(2);
        return;
      }
    }
  }

  /**
   * Where a role goes: the lesson's canonical point, carried onto the
   * learner's drawing through the two earliest roles they already have, or
   * placed in the clear part of the view when they have none yet.
   */
  private placement(lesson: Lesson, roles: Roles): (role: Role) => Coord {
    const canonical = (role: Role) => {
      const [x, y] = lesson.points[role] ?? [0, 0];
      return new Coord(x, y);
    };
    const bound = Object.keys(lesson.points).filter((role) => roles[role]);
    if (bound.length >= 2) {
      const [one, two] = bound;
      const map = similarity(
        canonical(one),
        canonical(two),
        coordOf(roles[one]!),
        coordOf(roles[two]!)
      );
      return (role) => map(canonical(role));
    }
    const view = this.placeInView(Object.keys(lesson.points).map(canonical));
    return (role) => view(canonical(role));
  }

  private placeInSlot(joint?: RealJoint, a?: RealJoint, b?: RealJoint): void {
    const leaf = linkBetween(this.links, a, b);
    const carrier = leaf && this.mechanism.rootLinkOwning(leaf);
    if (!joint || !carrier || !a || !b) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = Math.min(
      0.9,
      Math.max(0.1, ((joint.x - a.x) * dx + (joint.y - a.y) * dy) / (dx * dx + dy * dy))
    );
    this.mechanism.batched(() => {
      if (slotOn(joint, carrier, a, b)) {
        this.jointTypes.set(joint, 'pin-in-slot');
        return;
      }
      const at = { carrier, a, b, x: a.x + along * dx, y: a.y + along * dy };
      if (!this.mechanism.cutSlotOn(joint, at)) return;
      const slider = this.mechanism.sliderFor(
        this.mechanism.joints.find((live) => live.id === joint.id)
      );
      if (slider && !slider.rotates) this.jointTypes.set(slider, 'pin-in-slot');
      this.mechanism.save();
    });
  }

  private realJoints(): RealJoint[] {
    return real(this.mechanism.joints);
  }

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
  private placeInView(points: readonly Coord[]): (point: Coord) => Coord {
    const xs = points.map(({ x }) => x);
    const ys = points.map(({ y }) => y);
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
    const phone = this.viewport.isPhone();
    const drawer = onScreen(phone ? '#rightPanel .tutorialCard' : '#rightPanel');
    const strip = onScreen('.topStrip');
    const underneath = [
      onScreen('#bottomBar'),
      onScreen('.playbackRow'),
      onScreen('.sheetHandle'),
    ].filter((one): one is DOMRect => one !== undefined);

    const ceiling = strip ? Math.max(box.top, strip.bottom + gap) : box.top;
    const floor = underneath.reduce((low, one) => Math.min(low, one.top - gap), box.bottom);
    // The panel frames already include space around their cards.
    const sideGap = 8;
    const rightWall = drawer ? Math.min(box.right, drawer.left - sideGap) : box.right;

    // Beside the left panel, never below it. The panel's right edge is fixed —
    // it is a column of known width — but its height is not: it is a short help
    // card on an empty grid and two and a half times that once a joint is
    // selected, which is exactly what step three does on the way to step four.
    // Room measured below it is room the panel takes back a moment later, and
    // the joint the tutorial rings ends up underneath after all.
    const beside = {
      left: leftPanel ? Math.max(box.left, leftPanel.right + sideGap) : box.left,
      right: rightWall,
      top: ceiling,
      bottom: floor,
    };

    // Enough to draw a four-bar whose two ground joints can be told apart and
    // hit separately. Below this the window is narrower than the app's own
    // chrome and there is no honest answer -- the canvas at least keeps the
    // mechanism where the view is looking.
    const MIN_HEIGHT = 90;
    const MIN_WIDTH = 60;
    const fits = (
      room: { left: number; right: number; top: number; bottom: number },
      tall = MIN_HEIGHT
    ) => room.right - room.left >= MIN_WIDTH && room.bottom - room.top >= tall;

    // On a phone the drawer is a card across the whole width, so there is no
    // room beside it -- and falling back to the whole canvas built the
    // four-bar under the very card that names its joints. Under the card is
    // the other clear strip. It is short, so it is held to less height than
    // the side strip: a four-bar is wider than it is tall.
    const below = drawer
      ? {
          left: leftPanel && !phone ? beside.left : box.left,
          right: box.right,
          top: Math.max(ceiling, drawer.bottom + gap),
          bottom: floor,
        }
      : undefined;
    const belowFits = below && fits(below, phone ? 40 : MIN_HEIGHT / 1.5);
    const best =
      phone && belowFits
        ? below
        : fits(beside)
          ? beside
          : belowFits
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
