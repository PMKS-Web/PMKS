import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RealJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { barHalfWidth, orientedCapsulePath, R_PER_SCALE } from '../../model/joint-marks';
import { paintOf, PART_COLORS } from '../../model/joint-colors';
import { MODEL_SCALE } from '../../model/render-scale';
import { cylinderOfBarIn } from '../../model/cylinder';
import { fillShownOn } from '../../model/cylinder-skin';
import { isMomentTask, type Lesson, type Role, type TaskSpec } from '../../model/tutorials/lesson';
import { linkBetween, type Roles } from '../../model/tutorials/lesson-progress';
import { MechanismService } from '../../services/mechanism.service';
import { ColorService } from '../../services/color.service';
import { SettingsService } from '../../services/settings.service';
import { TutorialService } from '../../services/tutorial.service';

interface Point {
  x: number;
  y: number;
}

/** One shape in the picture, in model coordinates (y up). */
interface Shape {
  d: string;
  fill?: string;
  stroke?: string;
  kind: 'link' | 'ghost' | 'future' | 'pin' | 'ground' | 'mark' | 'arrow' | 'force';
}

interface Picture {
  shapes: Shape[];
  viewBox: string;
}

/**
 * A small picture of a lesson: the learner's own linkage with the step's
 * additions drawn as dashed ghosts, or, in the catalog, the finished build.
 *
 * Drawn from the drawing rather than shipped as an image, so it wears the
 * learner's own link colors and bar widths and is never out of date with the
 * lesson it illustrates. The step's ghosts are placed through the same
 * similarity Do This Step For Me uses, so the picture shows where the step's
 * own help would put the part.
 */
@Component({
  selector: 'app-tutorial-preview',
  templateUrl: './tutorial-preview.component.html',
  styleUrl: './tutorial-preview.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TutorialPreviewComponent {
  readonly lesson = input.required<Lesson>();
  /** The step whose additions to draw, from 1. Absent draws the finished build. */
  readonly step = input<number>();
  /** Read the learner's drawing. Off in the catalog, where no drawing is the lesson's yet. */
  readonly live = input(false);
  /** What the picture shows, for a screen reader. */
  readonly label = input('');

  private readonly mechanism = inject(MechanismService);
  private readonly tutorial = inject(TutorialService);

  private readonly finished = computed(() => this.catalogPicture(this.lesson()));

  picture(): Picture {
    return this.live() ? this.livePicture() : this.finished();
  }

  /** The finished build from the lesson's own points, in the app's link colors. */
  private catalogPicture(lesson: Lesson): Picture {
    const scale = MODEL_SCALE;
    const at = (role: Role): Point => {
      const [x, y] = lesson.points[role];
      return { x: x * scale, y: y * scale };
    };
    const half = barHalfWidth(scale) * 0.9;
    const shapes: Shape[] = lesson.shape.map(([a, b], index) => ({
      kind: 'link',
      d: capsule(at(a), at(b), half),
      fill: paintOf(PART_COLORS[index % PART_COLORS.length]),
    }));
    const roles = new Set(lesson.shape.flat());
    const grounded = groundedRoles(lesson);
    for (const role of roles) {
      if (grounded.has(role)) shapes.push(groundMark(at(role), half));
      shapes.push(pin(at(role), half * 0.55));
    }
    return { shapes, viewBox: frame(shapes, [...roles].map(at), half * 3) };
  }

  /** The learner's drawing, with what the step adds drawn over it. */
  private livePicture(): Picture {
    const lesson = this.lesson();
    const roles = this.tutorial.roles();
    const scale = SettingsService.objectScale;
    const half = barHalfWidth(scale);
    const shapes: Shape[] = [];
    const points: Point[] = [];

    // Inked by the canvas's own rule, so a cylinder's members wear the colors drawn on the grid.
    const cylinders = this.mechanism.sealedStructures();
    for (const link of this.mechanism.links) {
      if (!(link instanceof RealLink)) continue;
      const ink = fillShownOn(link, cylinderOfBarIn(cylinders, link));
      shapes.push({ kind: 'link', d: link.d, fill: paintOf(ink) });
    }
    const joints = this.mechanism.visibleJoints();
    for (const joint of joints) {
      points.push(joint);
      if (joint.ground) shapes.push(groundMark(joint, half));
    }

    for (const force of this.mechanism.forces) {
      const [tail, head] = force.arrowOutward
        ? [force.startCoord, force.endCoord]
        : [force.endCoord, force.startCoord];
      shapes.push({
        kind: 'force',
        d: arrowBetween(tail, head, half),
        stroke: paintOf(force.fill),
      });
      points.push(force.startCoord, force.endCoord);
    }

    const step = this.step();
    const tasks = step ? this.tutorial.tasks(step) : [];
    const place = this.placement(lesson, roles);
    // The rest of the build, faint, so an early step shows what it is part of.
    const drawn = this.tutorial.drawing().links;
    const future: Shape[] = lesson.shape
      .filter(([a, b]) => !linkBetween(drawn, roles[a], roles[b]))
      .map(([a, b]) => ({
        kind: 'future',
        d: capsule(roles[a] ?? place(a), roles[b] ?? place(b), half * 0.8),
      }));
    shapes.unshift(...future);
    const ghostFill = paintOf(ColorService.instance?.peekNextLinkColor() ?? PART_COLORS[0]);
    for (const { spec, done } of tasks) {
      if (done || isMomentTask(spec)) continue;
      for (const shape of this.ghostOf(spec, roles, place, half, ghostFill)) {
        shapes.push(shape);
      }
    }
    for (const shape of shapes) if (shape.kind === 'ghost') points.push(...shapePoints(shape));
    // Framed on the whole build, placed on the learner's own joints, so the
    // picture keeps one size as the drawing grows instead of zooming on a
    // single bar.
    for (const role of new Set(lesson.shape.flat())) points.push(roles[role] ?? place(role));
    for (const joint of joints) shapes.push(pin(joint, R_PER_SCALE * scale));
    const pad = half * 1.8;
    return { shapes, viewBox: frame(shapes, points, pad) };
  }

  /** The shapes a task would add, placed where the step's own help would put them. */
  private ghostOf(
    task: TaskSpec,
    roles: Roles,
    place: (role: Role) => Point,
    half: number,
    fill: string
  ): Shape[] {
    const from = (role: Role): Point => roles[role] ?? place(role);
    switch (task.kind) {
      case 'add-link':
        return [{ kind: 'ghost', d: capsule(from(task.at), from(task.to), half), fill }];
      case 'attach-link': {
        const start = from(task.at);
        const end = place(task.to);
        const level = task.level ? { x: end.x, y: start.y } : end;
        return [{ kind: 'ghost', d: capsule(start, level, half), fill }];
      }
      case 'attach-cylinder':
        return [{ kind: 'ghost', d: capsule(from(task.at), place(task.to), half * 1.4), fill }];
      case 'tracer': {
        const [a, b] = task.on.map(from);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return [{ kind: 'mark', d: circle(mid, half * 1.6) }];
      }
      case 'force': {
        const link = linkBetween(
          this.tutorial.drawing().links,
          roles[task.on[0]],
          roles[task.on[1]]
        );
        const [a, b] = task.on.map(from);
        const base = link?.CoM ?? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return [{ kind: 'arrow', d: arrow(base, half * 8, half) }];
      }
      case 'place-in-slot': {
        const [a, b] = task.on.map(from);
        return [
          { kind: 'mark', d: circle(from(task.at), half * 1.8) },
          { kind: 'ghost', d: capsule(lerp(a, b, 0.2), lerp(a, b, 0.8), half * 0.45) },
        ];
      }
      case 'ground':
      case 'input':
      case 'joint-type':
      case 'reaction':
        return roles[task.at] ? [{ kind: 'mark', d: circle(roles[task.at]!, half * 1.8) }] : [];
      default:
        return [];
    }
  }

  /** The lesson's canonical points carried onto the learner's two earliest roles. */
  private placement(lesson: Lesson, roles: Roles): (role: Role) => Point {
    const scale = MODEL_SCALE;
    const canonical = (role: Role): Point => {
      const [x, y] = lesson.points[role] ?? [0, 0];
      return { x: x * scale, y: y * scale };
    };
    const bound = Object.keys(lesson.points).filter((role) => roles[role]);
    if (bound.length < 2) {
      const anchor = bound[0] ? roles[bound[0]]! : undefined;
      if (!anchor) return canonical;
      const origin = canonical(bound[0]);
      return (role) => {
        const point = canonical(role);
        return { x: anchor.x + point.x - origin.x, y: anchor.y + point.y - origin.y };
      };
    }
    const [one, two] = bound;
    return similarity(canonical(one), canonical(two), roles[one]!, roles[two]!, canonical);
  }
}

function groundedRoles(lesson: Lesson): Set<Role> {
  const roles = new Set<Role>(lesson.ground ?? []);
  for (const step of lesson.steps)
    for (const task of step.tasks) if (task.kind === 'ground') roles.add(task.at);
  return roles;
}

function capsule(a: Point, b: Point, half: number): string {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return orientedCapsulePath({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle, length / 2, half);
}

function circle({ x, y }: Point, r: number): string {
  return `M ${x - r} ${y} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
}

function pin(point: Point, r: number): Shape {
  return { kind: 'pin', d: circle(point, r) };
}

/** The frame a grounded joint stands on: a wedge under it. */
function groundMark({ x, y }: Point, half: number): Shape {
  const w = half * 2.4;
  const h = half * 2.2;
  return { kind: 'ground', d: `M ${x} ${y} L ${x - w} ${y - h} L ${x + w} ${y - h} Z` };
}

function arrow(base: Point, length: number, half: number): string {
  return arrowBetween(base, { x: base.x + length * 0.45, y: base.y + length * 0.9 }, half);
}

function arrowBetween(base: Point, tip: Point, half: number): string {
  const angle = Math.atan2(tip.y - base.y, tip.x - base.x);
  const back = (side: number) => ({
    x: tip.x - half * 3 * Math.cos(angle) + side * half * 1.6 * Math.sin(angle),
    y: tip.y - half * 3 * Math.sin(angle) - side * half * 1.6 * Math.cos(angle),
  });
  const [l, r] = [back(1), back(-1)];
  return `M ${base.x} ${base.y} L ${tip.x} ${tip.y} M ${l.x} ${l.y} L ${tip.x} ${tip.y} L ${r.x} ${r.y}`;
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function similarity(
  fromA: Point,
  fromB: Point,
  toA: Point,
  toB: Point,
  source: (role: Role) => Point
): (role: Role) => Point {
  const s = { x: fromB.x - fromA.x, y: fromB.y - fromA.y };
  const t = { x: toB.x - toA.x, y: toB.y - toA.y };
  const d = s.x * s.x + s.y * s.y || 1;
  const re = (t.x * s.x + t.y * s.y) / d;
  const im = (t.y * s.x - t.x * s.y) / d;
  return (role) => {
    const p = source(role);
    const dx = p.x - fromA.x;
    const dy = p.y - fromA.y;
    return { x: toA.x + re * dx - im * dy, y: toA.y + im * dx + re * dy };
  };
}

/** Every number pair in a path, as points: enough to frame it. */
function shapePoints(shape: Shape): Point[] {
  const numbers = shape.d.match(/-?\d+(\.\d+)?(e-?\d+)?/g)?.map(Number) ?? [];
  const points: Point[] = [];
  // Arc commands carry radii and flags too; framing on them only adds margin.
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
  return points;
}

/** A square-ish view around the points, flipped so model y-up reads up. */
function frame(shapes: Shape[], points: Point[], pad: number): string {
  if (points.length === 0) points = shapes.flatMap(shapePoints);
  if (points.length === 0) return '-100 -60 200 120';
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  let minX = Math.min(...xs) - pad;
  let maxX = Math.max(...xs) + pad;
  let minY = Math.min(...ys) - pad;
  let maxY = Math.max(...ys) + pad;
  // Never narrower than half its width, so one bar does not fill the card edge to edge.
  const width = maxX - minX;
  const height = maxY - minY;
  const wantHeight = Math.max(height, width * 0.45);
  const wantWidth = Math.max(width, wantHeight * 1.6);
  minX -= (wantWidth - width) / 2;
  maxX += (wantWidth - width) / 2;
  minY -= (wantHeight - height) / 2;
  maxY += (wantHeight - height) / 2;
  return `${minX} ${-maxY} ${maxX - minX} ${maxY - minY}`;
}
