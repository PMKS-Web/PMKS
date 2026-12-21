import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { barHalfWidth, orientedCapsulePath } from '../../model/joint-marks';
import { paintOf, PART_COLORS } from '../../model/joint-colors';
import { ModelFrameDirective } from '../../model-frame.directive';
import { MODEL_SCALE } from '../../model/render-scale';
import { isMomentTask, type Lesson, type Role, type TaskSpec } from '../../model/tutorials/lesson';
import { linkBetween, type Roles } from '../../model/tutorials/lesson-progress';
import { MechanismService } from '../../services/mechanism.service';
import { ColorService } from '../../services/color.service';
import { SettingsService } from '../../services/settings.service';
import { TutorialService } from '../../services/tutorial.service';
import { tutorialCanvasSnapshot } from '../../services/export/canvas-svg';

interface Point {
  x: number;
  y: number;
}

/** One shape in the picture, in model coordinates (y up). */
interface Shape {
  d: string;
  fill?: string;
  kind: 'ghost' | 'future' | 'mark' | 'arrow';
}

interface Picture {
  shapes: Shape[];
  viewBox: string;
  still?: string;
}

/** A frozen canvas still with step guides, or a canvas thumbnail of the finished lesson. */
@Component({
  selector: 'app-tutorial-preview',
  templateUrl: './tutorial-preview.component.html',
  imports: [ModelFrameDirective],
  styleUrl: './tutorial-preview.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class TutorialPreviewComponent {
  readonly lesson = input.required<Lesson>();
  /** The step whose additions to draw, from 1. Absent shows the finished build thumbnail. */
  readonly step = input<number>();
  readonly animateThumbnail = input(false);
  /** What the picture shows, for a screen reader. */
  readonly label = input('');

  private readonly mechanism = inject(MechanismService);
  private readonly settings = inject(SettingsService);
  private readonly tutorial = inject(TutorialService);

  protected readonly picture = signal<Picture | undefined>(undefined);
  protected readonly thumbnail = computed(() => `assets/tutorials/${this.lesson().id}.png`);

  constructor() {
    afterRenderEffect({
      read: () => {
        const step = this.step();
        const lesson = this.lesson();
        // Wait for the canvas to paint the step being entered, then leave its
        // view alone through drags, edits and playback on that step.
        if (step !== undefined) {
          untracked(() => this.picture.set(this.stepPicture(lesson, step)));
        }
      },
    });
  }

  private stepPicture(lesson: Lesson, step: number): Picture {
    const roles = this.tutorial.roles();
    const place = this.placement(lesson, roles);
    const half = barHalfWidth(this.settings.drawingScale);
    const { links, cylinders } = this.tutorial.drawing();
    const shapes: Shape[] = lesson.shape
      .filter(([a, b]) => {
        const first = roles[a];
        const second = roles[b];
        return (
          !linkBetween(links, first, second) &&
          !cylinders.some(
            ({ mountA, mountB }) =>
              (mountA === first && mountB === second) || (mountB === first && mountA === second)
          )
        );
      })
      .map(([a, b]) => ({
        kind: 'future',
        d: capsule(roles[a] ?? place(a), roles[b] ?? place(b), half * 0.8),
      }));

    const ghostFill = paintOf(ColorService.instance?.peekNextLinkColor() ?? PART_COLORS[0]);
    for (const { spec, done } of this.tutorial.tasks(step)) {
      if (!done && !isMomentTask(spec))
        shapes.push(...this.ghostOf(spec, roles, place, half, ghostFill));
    }

    const points = [
      ...this.mechanism.visibleJoints(),
      ...this.mechanism.forces.flatMap(({ startCoord, endCoord }) => [startCoord, endCoord]),
      ...[...new Set(lesson.shape.flat())].map((role) => roles[role] ?? place(role)),
    ];
    const viewBox = frame(points, this.settings.drawingScale * 0.8);
    return { shapes, viewBox, still: tutorialCanvasSnapshot(viewBox) };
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

        return [{ kind: 'ghost', d: capsule(start, end, half), fill }];
      }
      case 'attach-cylinder':
        return [{ kind: 'ghost', d: capsule(from(task.at), place(task.to), half * 1.4), fill }];
      case 'tracer': {
        const [a, b] = task.on.map(from);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return [{ kind: 'mark', d: circle(mid, half * 1.6) }];
      }
      case 'draw-disc': {
        const [pivot, rim] = task.on.map(from);
        return [
          { kind: 'ghost', d: circle(pivot, Math.hypot(rim.x - pivot.x, rim.y - pivot.y) + half) },
        ];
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
        return [{ kind: 'ghost', d: capsule(lerp(a, b, 0.2), lerp(a, b, 0.8), half * 0.45) }];
      }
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

function capsule(a: Point, b: Point, half: number): string {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return orientedCapsulePath({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle, length / 2, half);
}

function circle({ x, y }: Point, r: number): string {
  return `M ${x - r} ${y} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
}

function arrow(base: Point, length: number, half: number): string {
  return arrowBetween(
    { x: base.x + length / Math.sqrt(10), y: base.y + (3 * length) / Math.sqrt(10) },
    base,
    half
  );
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

/** Fit the drawing and the lesson's guides in the same frame. */
function frame(points: Point[], pad: number): string {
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
