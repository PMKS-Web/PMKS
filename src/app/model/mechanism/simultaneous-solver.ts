/**
 * Solving a set of joints that can only be solved together (§2.7a).
 *
 * The ordering walk places one joint at a time from two already-known ones.
 * Most linkages yield to that; some do not. A gripper whose plate reaches two
 * arms through four short links, with each arm riding two fixed rails, has no
 * joint anywhere in it that two known joints locate — the plate's pose and both
 * arms are five unknowns tied by five constraints that hold or fail together.
 * The walk reports every joint unsolvable and the mechanism refuses to run.
 *
 * What replaces the walk here is the constraint set itself, solved by
 * Newton-Raphson from the previous timestep's pose. Seeding from the previous
 * pose is not an optimisation: a constraint set has several roots — the mirror
 * assembly, the far branch of every dyad — and starting a hair from last
 * frame's answer is what picks the one the mechanism actually moved to.
 */

/** Every constraint reads as a *length* that has to come out zero. */
export type Constraint =
  | { kind: 'distance'; a: string; b: string; length: number }
  /** A zero-length block: its two joints are one point (§2.10 item 1). */
  | { kind: 'coincident'; a: string; b: string }
  /**
   * `point` held at fixed coordinates in the frame `from` -> `to` carries.
   *
   * A rigid body's extra joints used to be pinned by a distance to each of two
   * anchors, which is the right count of constraints and the wrong two. Where
   * the three points are collinear both gradients lie along the same line, the
   * two rows collapse to one, and the body is left free to bend sideways. A
   * scissor lift is nothing but collinear bodies — a straight arm pinned at its
   * middle — so its rate system came out rank 19 of 22 and least squares spread
   * the missing three directions over every joint in the machine.
   *
   * Resolving the offset along and across the anchor line instead keeps the
   * same two rows independent at every pose, and picks the side of the line the
   * body is actually on rather than leaving the mirror pose an equal answer.
   */
  | {
      kind: 'rigidOffset';
      point: string;
      from: string;
      to: string;
      /** Offset along the unit vector from `from` to `to`. */
      along: number;
      /** Offset across it, positive to the left of that vector. */
      across: number;
    }
  /** `point` lies on the line through `from` and `to`, wherever those end up. */
  | { kind: 'onLine'; point: string; from: string; to: string }
  /** `point` lies on a line fixed in the world. */
  | { kind: 'onFixedLine'; point: string; at: [number, number]; dir: [number, number] }
  /** Two directions stay parallel — what a weld says about a rider and its slot. */
  /**
   * The angle from `b1`->`b2` round to `a1`->`a2`, held at the value the
   * drawing was made with rather than at zero.
   *
   * A rider welded into a slot need not lie *along* that slot -- it can be
   * welded across it at any angle, and that angle is what the weld holds. So
   * the angle is captured from the pose the system is built at, the same way
   * `distance` captures a length, and `sin`/`cos` carry it. At sin 0, cos 1
   * this is plain parallelism, which is all a sealed cylinder's rod ever needs.
   */
  | {
      kind: 'fixedAngle';
      a1: string;
      a2: string;
      b1: string;
      b2: string;
      sin: number;
      cos: number;
    }
  /**
   * The direction `a1`->`a2` holds a heading fixed in the *world*.
   *
   * What a weld says at a block on a grounded guide. The floating case above
   * holds an angle between two moving directions; here the second direction is
   * the guide's own, which does not move, so there is nothing to name it with
   * — a pair of joints on the world would have to be invented to say the same
   * thing, and inventing joints to express an angle is how a solver acquires
   * degrees of freedom nobody drew.
   *
   * `dir` is a unit vector captured from the pose the system was built at.
   */
  | { kind: 'fixedDirection'; a1: string; a2: string; dir: [number, number] }
  /** A length the drive prescribes, supplied fresh each sample. */
  | { kind: 'driven'; a: string; b: string }
  /**
   * An *angle* the drive prescribes: the angle at `pivot`, from `reference`
   * round to `driven`, supplied fresh each sample (§2.9).
   *
   * This is what driving a floating pin means. It reads as a length like every
   * other row — the driven point's distance from where the commanded angle
   * would put it — so one tolerance covers the whole system.
   */
  | { kind: 'drivenAngle'; pivot: string; reference: string; driven: string };

export interface SimultaneousSystem {
  /** Joints solved together, in the order their coordinates enter the vector. */
  unknownIds: string[];
  constraints: Constraint[];
}

export type PositionMap = Map<string, number[]>;

/**
 * The part of a motion that is prescribed rather than solved for.
 *
 * A coupled partition is solved against a moving boundary: the driven body,
 * put where this sample wants it before the constraint set is asked anything,
 * and the grounds, which are not going anywhere. Both are known exactly, which
 * is what leaves the rest a linear problem.
 */
export interface BoundaryMotion {
  velocity: PositionMap;
  acceleration: PositionMap;
}

/** How close to zero every residual has to get, in model units. */
const TOLERANCE = 1e-6;
/** Enough for a damped solve to walk in from a poor pose; a good one takes three. */
const MAX_ITERATIONS = 60;
/**
 * Levenberg–Marquardt damping, and how it is allowed to move.
 *
 * Plain Newton is the wrong tool here and fails on exactly the mechanisms this
 * solver exists for. A toggle clamp works *because* it passes close to a
 * dead-center — that is where its mechanical advantage comes from — and near
 * one the Jacobian is nearly singular, so an undamped step is enormous and
 * lands somewhere unrelated. Damping turns the step back toward steepest
 * descent exactly as far as it needs to, and no further.
 */
const INITIAL_DAMPING = 1e-6;
const MIN_DAMPING = 1e-12;
const MAX_DAMPING_TRIES = 24;

/**
 * Residuals of the whole system at a pose, each one a length.
 *
 * Cross products are divided by the length they were taken against, so an
 * incidence constraint reports how far off the line the point actually is
 * rather than an area. Mixing areas and lengths in one vector would make the
 * tolerance mean two different things and the Jacobian badly scaled.
 */
export function residuals(
  system: SimultaneousSystem,
  positions: PositionMap,
  command: number
): number[] {
  const at = (id: string): number[] => positions.get(id) ?? [0, 0];
  const out: number[] = [];
  for (const c of system.constraints) {
    switch (c.kind) {
      case 'distance':
      case 'driven': {
        const [ax, ay] = at(c.a);
        const [bx, by] = at(c.b);
        const want = c.kind === 'driven' ? command : c.length;
        out.push(Math.hypot(ax - bx, ay - by) - want);
        break;
      }
      case 'coincident': {
        const [ax, ay] = at(c.a);
        const [bx, by] = at(c.b);
        out.push(ax - bx, ay - by);
        break;
      }
      case 'onLine': {
        const [px, py] = at(c.point);
        const [fx, fy] = at(c.from);
        const [tx, ty] = at(c.to);
        const ex = tx - fx;
        const ey = ty - fy;
        const span = Math.hypot(ex, ey);
        out.push(span < 1e-9 ? 0 : ((px - fx) * ey - (py - fy) * ex) / span);
        break;
      }
      case 'rigidOffset': {
        const [px, py] = at(c.point);
        const [fx, fy] = at(c.from);
        const [tx, ty] = at(c.to);
        const ex = tx - fx;
        const ey = ty - fy;
        const wx = px - fx;
        const wy = py - fy;
        const span = Math.hypot(ex, ey);
        if (span < 1e-9) {
          out.push(0, 0);
          break;
        }
        out.push((wx * ex + wy * ey) / span - c.along, (ex * wy - ey * wx) / span - c.across);
        break;
      }
      case 'onFixedLine': {
        const [px, py] = at(c.point);
        const span = Math.hypot(c.dir[0], c.dir[1]);
        out.push(span < 1e-9 ? 0 : ((px - c.at[0]) * c.dir[1] - (py - c.at[1]) * c.dir[0]) / span);
        break;
      }
      case 'drivenAngle': {
        // r = |w| sin(phi - theta): how far the driven point is from the
        // direction the commanded angle puts it in, as a length.
        const [px, py] = at(c.pivot);
        const [rx, ry] = at(c.reference);
        const [dx, dy] = at(c.driven);
        const ax = rx - px;
        const ay = ry - py;
        const wx = dx - px;
        const wy = dy - py;
        const arm = Math.hypot(ax, ay);
        out.push(
          arm < 1e-9
            ? 0
            : ((ax * wy - ay * wx) * Math.cos(command) - (ax * wx + ay * wy) * Math.sin(command)) /
                arm
        );
        break;
      }
      case 'fixedAngle': {
        const [a1x, a1y] = at(c.a1);
        const [a2x, a2y] = at(c.a2);
        const [b1x, b1y] = at(c.b1);
        const [b2x, b2y] = at(c.b2);
        const ux = a2x - a1x;
        const uy = a2y - a1y;
        const vx = b2x - b1x;
        const vy = b2y - b1y;
        const uLen = Math.hypot(ux, uy);
        const vLen = Math.hypot(vx, vy);
        // Zero when the two directions stand at the captured angle. Scaled by
        // the slot's length so it reads as the rider's far end missing its
        // place, in model units, like every other row.
        const off = c.cos * (ux * vy - uy * vx) + c.sin * (ux * vx + uy * vy);
        out.push(uLen < 1e-9 || vLen < 1e-9 ? 0 : off / vLen);
        break;
      }
      case 'fixedDirection': {
        const [a1x, a1y] = at(c.a1);
        const [a2x, a2y] = at(c.a2);
        const ux = a2x - a1x;
        const uy = a2y - a1y;
        // How far the far end stands off the heading it is held at, signed the
        // way the drawing turns. `dir` is a unit vector, so the cross product
        // is already a length and reads like every other row.
        out.push(c.dir[0] * uy - c.dir[1] * ux);
        break;
      }
    }
  }
  return out;
}

/**
 * How fast each residual is changing *because the mechanism is moving*, with
 * every acceleration taken as zero.
 *
 * Differentiating `r(x(t), c(t)) = 0` twice gives
 *
 *     0 = J xddot + F_c cddot + gamma
 *     gamma = xdot^T H xdot + 2 r_xc xdot cdot + r_cc cdot^2
 *
 * -- every term with no acceleration in it. The last one is easy to leave out
 * of a formula and is real: `drivenAngle` is the only row the command appears
 * in nonlinearly, and it carries both cross terms.
 *
 * and `gamma` is what this returns, row by row. It is the whole of the
 * velocity-dependent part: the crank turning, the boundary moving, and the
 * command advancing, all of it.
 *
 * It used to be three separate central differences -- of `J_q`, of `J_b`, and
 * of the command row -- taken along a step small enough to be accurate and
 * large enough not to be lost to round-off. There is no such step in general.
 * Scaled to a fixed displacement it was wrong on a small drawing; scaled to
 * the extent of the points the rows read, a two-unit rod on a hundred-thousand
 * unit guide got a step of ten and an answer wrong in its first digit. The
 * guide's far end changes nothing about the local motion, and no global length
 * can know that.
 *
 * So none of it is differenced. Every row here is the exact second derivative
 * of the matching case in `residuals`, and `constraint-second-order.spec.ts`
 * checks each one against a central difference on a pose where a central
 * difference is trustworthy.
 */
export function secondOrderTerms(
  system: SimultaneousSystem,
  positions: PositionMap,
  velocities: PositionMap,
  command: number,
  commandRate: number
): number[] {
  const at = (id: string): number[] => positions.get(id) ?? [0, 0];
  const rateOf = (id: string): number[] => velocities.get(id) ?? [0, 0];
  const minus = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1]];
  const cross = (a: number[], b: number[]) => a[0] * b[1] - a[1] * b[0];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1];

  /** A span's length and its two time derivatives, accelerations taken as zero. */
  const spanOf = (e: number[], eRate: number[]) => {
    const length = Math.hypot(e[0], e[1]);
    const rate = length < 1e-9 ? 0 : dot(e, eRate) / length;
    return {
      length,
      rate,
      secondOrder: length < 1e-9 ? 0 : (dot(eRate, eRate) - rate * rate) / length,
    };
  };

  /**
   * The second derivative of `value / length`, given each part's own.
   *
   * Four of the rows below are a numerator over a span, and they differ only
   * in what the numerator is.
   */
  const overSpan = (
    value: number,
    valueRate: number,
    valueSecondOrder: number,
    span: { length: number; rate: number; secondOrder: number }
  ): number => {
    const l = span.length;
    return (
      valueSecondOrder / l -
      (2 * valueRate * span.rate) / (l * l) -
      (value * span.secondOrder) / (l * l) +
      (2 * value * span.rate * span.rate) / (l * l * l)
    );
  };

  const out: number[] = [];
  for (const c of system.constraints) {
    switch (c.kind) {
      case 'distance':
      case 'driven': {
        // r = |d| - want. The commanded length's own second derivative is zero
        // -- the drive is read at constant rate -- so all that is left is how
        // fast the separation's *direction* is turning.
        const d = minus(at(c.a), at(c.b));
        const dRate = minus(rateOf(c.a), rateOf(c.b));
        out.push(spanOf(d, dRate).secondOrder);
        break;
      }
      // Linear in the coordinates, so there is no second-order term at all.
      case 'coincident':
        out.push(0, 0);
        break;
      case 'onFixedLine':
      case 'fixedDirection':
        out.push(0);
        break;
      case 'onLine': {
        const w = minus(at(c.point), at(c.from));
        const e = minus(at(c.to), at(c.from));
        const wRate = minus(rateOf(c.point), rateOf(c.from));
        const eRate = minus(rateOf(c.to), rateOf(c.from));
        const span = spanOf(e, eRate);
        if (span.length < 1e-9) {
          out.push(0);
          break;
        }
        out.push(
          overSpan(cross(w, e), cross(wRate, e) + cross(w, eRate), 2 * cross(wRate, eRate), span)
        );
        break;
      }
      case 'rigidOffset': {
        const w = minus(at(c.point), at(c.from));
        const e = minus(at(c.to), at(c.from));
        const wRate = minus(rateOf(c.point), rateOf(c.from));
        const eRate = minus(rateOf(c.to), rateOf(c.from));
        const span = spanOf(e, eRate);
        if (span.length < 1e-9) {
          out.push(0, 0);
          break;
        }
        // The constants `along` and `across` fall out of both derivatives.
        out.push(
          overSpan(dot(w, e), dot(wRate, e) + dot(w, eRate), 2 * dot(wRate, eRate), span),
          overSpan(cross(e, w), cross(eRate, w) + cross(e, wRate), 2 * cross(eRate, wRate), span)
        );
        break;
      }
      case 'drivenAngle': {
        const a = minus(at(c.reference), at(c.pivot));
        const w = minus(at(c.driven), at(c.pivot));
        const aRate = minus(rateOf(c.reference), rateOf(c.pivot));
        const wRate = minus(rateOf(c.driven), rateOf(c.pivot));
        const span = spanOf(a, aRate);
        if (span.length < 1e-9) {
          out.push(0);
          break;
        }
        // The numerator carries the command as well as the pose, so it is the
        // one row with cross terms between the two.
        const sine = Math.sin(command);
        const cosine = Math.cos(command);
        const turn = cross(a, w);
        const turnRate = cross(aRate, w) + cross(a, wRate);
        const reach = dot(a, w);
        const reachRate = dot(aRate, w) + dot(a, wRate);
        const value = turn * cosine - reach * sine;
        const valueRate =
          turnRate * cosine - reachRate * sine - commandRate * (turn * sine + reach * cosine);
        const valueSecondOrder =
          2 * cross(aRate, wRate) * cosine -
          2 * dot(aRate, wRate) * sine -
          2 * commandRate * (turnRate * sine + reachRate * cosine) +
          commandRate * commandRate * (reach * sine - turn * cosine);
        out.push(overSpan(value, valueRate, valueSecondOrder, span));
        break;
      }
      case 'fixedAngle': {
        const u = minus(at(c.a2), at(c.a1));
        const v = minus(at(c.b2), at(c.b1));
        const uRate = minus(rateOf(c.a2), rateOf(c.a1));
        const vRate = minus(rateOf(c.b2), rateOf(c.b1));
        const span = spanOf(v, vRate);
        if (Math.hypot(u[0], u[1]) < 1e-9 || span.length < 1e-9) {
          out.push(0);
          break;
        }
        out.push(
          overSpan(
            c.cos * cross(u, v) + c.sin * dot(u, v),
            c.cos * (cross(uRate, v) + cross(u, vRate)) + c.sin * (dot(uRate, v) + dot(u, vRate)),
            2 * (c.cos * cross(uRate, vRate) + c.sin * dot(uRate, vRate)),
            span
          )
        );
        break;
      }
    }
  }
  return out;
}

/**
 * The Jacobian of `residuals`, derived rather than differenced.
 *
 * Finite differences are not good enough here, and the mechanism that needs
 * this solver is exactly the one that shows it: near a toggle the system's
 * condition number runs to millions, which amplifies the ~1e-6 relative error
 * of a differenced derivative into a step that is wrong in its first digit.
 * The solve then stalls a long way from an answer while reporting that it
 * cannot do better. Every row below is the exact derivative of the matching
 * case in `residuals`, and the two are checked against each other in the spec.
 */
export function jacobian(
  system: SimultaneousSystem,
  positions: PositionMap,
  columnOf: Map<string, number>,
  commandedAngle: number = 0
): number[][] {
  const width = columnOf.size * 2;
  const at = (id: string): number[] => positions.get(id) ?? [0, 0];
  const rows: number[][] = [];
  const row = () => {
    const created = new Array(width).fill(0);
    rows.push(created);
    return created;
  };
  const add = (into: number[], id: string, dx: number, dy: number) => {
    const column = columnOf.get(id);
    if (column === undefined) return;
    into[column * 2] += dx;
    into[column * 2 + 1] += dy;
  };

  for (const c of system.constraints) {
    switch (c.kind) {
      case 'distance':
      case 'driven': {
        const [ax, ay] = at(c.a);
        const [bx, by] = at(c.b);
        const length = Math.hypot(ax - bx, ay - by) || 1;
        const ux = (ax - bx) / length;
        const uy = (ay - by) / length;
        const current = row();
        add(current, c.a, ux, uy);
        add(current, c.b, -ux, -uy);
        break;
      }
      case 'coincident': {
        const x = row();
        add(x, c.a, 1, 0);
        add(x, c.b, -1, 0);
        const y = row();
        add(y, c.a, 0, 1);
        add(y, c.b, 0, -1);
        break;
      }
      case 'onLine': {
        const [px, py] = at(c.point);
        const [fx, fy] = at(c.from);
        const [tx, ty] = at(c.to);
        const ex = tx - fx;
        const ey = ty - fy;
        const wx = px - fx;
        const wy = py - fy;
        const span = Math.hypot(ex, ey) || 1;
        const cross = wx * ey - wy * ex;
        // r = cross / span, so both the numerator and the length it is
        // measured against move when the slot's own joints do.
        const scaled = cross / (span * span * span);
        const current = row();
        add(current, c.point, ey / span, -ex / span);
        add(current, c.from, (-ey + wy) / span + scaled * ex, (-wx + ex) / span + scaled * ey);
        add(current, c.to, -wy / span - scaled * ex, wx / span - scaled * ey);
        break;
      }
      case 'rigidOffset': {
        // r1 = (w.e)/L, r2 = (e x w)/L, with e = to - from and w = point - from.
        // Both are differentiated through w and through e, and `from` moves
        // both at once because it is subtracted from each.
        const [px, py] = at(c.point);
        const [fx, fy] = at(c.from);
        const [tx, ty] = at(c.to);
        const ex = tx - fx;
        const ey = ty - fy;
        const wx = px - fx;
        const wy = py - fy;
        const span = Math.hypot(ex, ey) || 1;
        const alongNumerator = wx * ex + wy * ey;
        const acrossNumerator = ex * wy - ey * wx;
        const cubed = span * span * span;
        const alongByW = [ex / span, ey / span];
        const alongByE = [
          wx / span - (alongNumerator * ex) / cubed,
          wy / span - (alongNumerator * ey) / cubed,
        ];
        const acrossByW = [-ey / span, ex / span];
        const acrossByE = [
          wy / span - (acrossNumerator * ex) / cubed,
          -wx / span - (acrossNumerator * ey) / cubed,
        ];
        for (const [byW, byE] of [
          [alongByW, alongByE],
          [acrossByW, acrossByE],
        ]) {
          const current = row();
          add(current, c.point, byW[0], byW[1]);
          add(current, c.to, byE[0], byE[1]);
          add(current, c.from, -byW[0] - byE[0], -byW[1] - byE[1]);
        }
        break;
      }
      case 'onFixedLine': {
        const span = Math.hypot(c.dir[0], c.dir[1]) || 1;
        const current = row();
        add(current, c.point, c.dir[1] / span, -c.dir[0] / span);
        break;
      }
      case 'drivenAngle': {
        // r = N / |a|, with N the numerator in `residuals` above. Both the
        // numerator and the arm it is divided by move when the pivot or the
        // reference joint does, which is the whole of why this row is longer
        // than it looks like it should be.
        const [px, py] = at(c.pivot);
        const [rx, ry] = at(c.reference);
        const [dx, dy] = at(c.driven);
        const ax = rx - px;
        const ay = ry - py;
        const wx = dx - px;
        const wy = dy - py;
        const arm = Math.hypot(ax, ay) || 1;
        const cos = Math.cos(commandedAngle);
        const sin = Math.sin(commandedAngle);
        const numerator = (ax * wy - ay * wx) * cos - (ax * wx + ay * wy) * sin;
        // d(numerator) with respect to a = reference - pivot, and w = driven - pivot.
        const dNdax = wy * cos - wx * sin;
        const dNday = -wx * cos - wy * sin;
        const dNdwx = -ay * cos - ax * sin;
        const dNdwy = ax * cos - ay * sin;
        // d(N/|a|) carries the quotient term only through a.
        const dRdax = dNdax / arm - (numerator * ax) / (arm * arm * arm);
        const dRday = dNday / arm - (numerator * ay) / (arm * arm * arm);
        const dRdwx = dNdwx / arm;
        const dRdwy = dNdwy / arm;
        const current = row();
        add(current, c.reference, dRdax, dRday);
        add(current, c.driven, dRdwx, dRdwy);
        // The pivot is subtracted from both, so it moves both ways at once.
        add(current, c.pivot, -dRdax - dRdwx, -dRday - dRdwy);
        break;
      }
      case 'fixedDirection': {
        // R = (a2 - a1) x dir, linear in both points, so the derivative is the
        // constant heading itself.
        const current = row();
        add(current, c.a2, -c.dir[1], c.dir[0]);
        add(current, c.a1, c.dir[1], -c.dir[0]);
        break;
      }
      case 'fixedAngle': {
        const [a1x, a1y] = at(c.a1);
        const [a2x, a2y] = at(c.a2);
        const [b1x, b1y] = at(c.b1);
        const [b2x, b2y] = at(c.b2);
        const ux = a2x - a1x;
        const uy = a2y - a1y;
        const vx = b2x - b1x;
        const vy = b2y - b1y;
        const span = Math.hypot(vx, vy) || 1;
        const off = c.cos * (ux * vy - uy * vx) + c.sin * (ux * vx + uy * vy);
        const scaled = off / (span * span * span);
        const uxD = (c.cos * vy + c.sin * vx) / span;
        const uyD = (-c.cos * vx + c.sin * vy) / span;
        const vxD = (-c.cos * uy + c.sin * ux) / span - scaled * vx;
        const vyD = (c.cos * ux + c.sin * uy) / span - scaled * vy;
        const current = row();
        add(current, c.a2, uxD, uyD);
        add(current, c.a1, -uxD, -uyD);
        add(current, c.b2, vxD, vyD);
        add(current, c.b1, -vxD, -vyD);
        break;
      }
    }
  }
  return rows;
}

/**
 * How small a column may get, once the ones before it have been projected out,
 * before the constraints stop being independent.
 *
 * Compared against columns already scaled to unit length, so it is a ratio
 * rather than a length and means the same thing whatever the mechanism is
 * measured in. Set well above the 1e-16 where float noise lives and well below
 * anything a real linkage produces away from a dead-center.
 */
const RANK_TOLERANCE = 1e-7;

/**
 * Whether the constraints pin the unknowns down at this pose, rather than
 * leaving a direction they are free to drift along.
 *
 * Counting rows is not enough. A square system whose Jacobian loses a column is
 * a mechanism at a dead-center, or one whose constraints say the same thing
 * twice — and Levenberg–Marquardt will happily return *an* answer for it, drawn
 * from whichever direction the damping happened to favor. That answer is a
 * picture of a linkage the user did not build, which is the one outcome worth
 * refusing over.
 *
 * Pivoted Gram-Schmidt on the columns, each scaled to unit length first: the
 * smallest pivot it reaches is a scaled singular value, and scaling is what
 * stops a mechanism being called singular merely because one joint's residuals
 * are numerically larger than another's.
 */
export function hasFullColumnRank(
  system: SimultaneousSystem,
  positions: PositionMap,
  command: number = 0
): boolean {
  const ids = system.unknownIds;
  const width = ids.length * 2;
  if (width === 0) return false;
  const columnOf = new Map(ids.map((id, index) => [id, index]));
  const rows = jacobian(system, positions, columnOf, command);
  if (rows.length < width) return false;

  const height = rows.length;
  const remaining: Float64Array[] = [];
  for (let column = 0; column < width; column++) {
    const values = new Float64Array(height);
    for (let i = 0; i < height; i++) values[i] = rows[i][column];
    const length = norm(values);
    // A column of zeros is an unknown no constraint mentions at all.
    if (length < RANK_TOLERANCE) return false;
    for (let i = 0; i < height; i++) values[i] = values[i] / length;
    remaining.push(values);
  }

  // Each remaining column is kept as its residual against the basis so far, and
  // only the newest direction is projected out of it on each pass. That is the
  // same subtractions, in the same order, as projecting every direction out of
  // the original column again each time -- so the same answer to the last bit
  // -- without redoing all of them on every pass. Redoing them made this cubic
  // in the joint count, and it runs at every sample a live chart draws: on a
  // gripper with two cylinders it was most of a second per pointer move.
  while (remaining.length > 0) {
    let bestIndex = -1;
    let bestLength = 0;
    for (let index = 0; index < remaining.length; index++) {
      const length = norm(remaining[index]);
      if (length > bestLength) {
        bestIndex = index;
        bestLength = length;
      }
    }
    // Taking the longest remaining column each time is what makes the smallest
    // pivot meaningful: any other order can make a full-rank matrix look
    // deficient by unlucky elimination.
    if (bestIndex < 0 || bestLength < RANK_TOLERANCE) return false;
    const direction = remaining[bestIndex];
    for (let i = 0; i < height; i++) direction[i] = direction[i] / bestLength;
    remaining.splice(bestIndex, 1);
    for (const residual of remaining) {
      let projection = 0;
      for (let i = 0; i < height; i++) projection += residual[i] * direction[i];
      for (let i = 0; i < height; i++) residual[i] = residual[i] - projection * direction[i];
    }
  }
  return true;
}

function norm(vector: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < vector.length; i++) sum += vector[i] * vector[i];
  return Math.sqrt(sum);
}

/** Solve `A x = b` by Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) {
      // Singular: the mechanism is at a configuration where the constraints
      // stop being independent — a toggle. The caller reads that as a reversal.
      return undefined;
    }
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = m[row][col] / m[col][col];
      for (let k = col; k <= n; k++) m[row][k] -= factor * m[col][k];
    }
  }
  // Fully reduced above: row i holds one variable, scaled by its own pivot.
  return m.map((row, i) => row[n] / row[i]);
}

/**
 * Move the unknown joints until every constraint is satisfied.
 *
 * Returns false when Newton will not converge, which the position solver reads
 * exactly as it reads any other refusal: the mechanism has reached a limit and
 * turns around.
 */
export function solveSimultaneous(
  system: SimultaneousSystem,
  positions: PositionMap,
  command: number
): boolean {
  const ids = system.unknownIds;
  const n = ids.length * 2;
  if (n === 0) return true;

  const read = (): number[] => ids.flatMap((id) => positions.get(id) ?? [0, 0]);
  const write = (x: number[]): void => {
    ids.forEach((id, i) => positions.set(id, [x[i * 2], x[i * 2 + 1]]));
  };
  const evaluate = (x: number[]): number[] => {
    write(x);
    return residuals(system, positions, command);
  };
  const worst = (f: number[]) => Math.max(...f.map(Math.abs));
  // Accepted on the sum of squares, finished on the largest single residual.
  // The two have to be different measures: a damped least-squares step reduces
  // the sum, and judging it by the largest residual instead rejects perfectly
  // good steps that move the worst row around between constraints — which
  // showed up as small commands failing where large ones succeeded.
  const cost = (f: number[]) => f.reduce((sum, value) => sum + value * value, 0);

  let x = read();
  let f = evaluate(x);
  let error = cost(f);
  let damping = INITIAL_DAMPING;

  const columnOf = new Map(ids.map((id, index) => [id, index]));

  for (let iteration = 0; iteration < MAX_ITERATIONS && worst(f) >= TOLERANCE; iteration++) {
    write(x);
    const derivative = jacobian(system, positions, columnOf, command);

    // Damp until the step actually improves matters. Accepting a step that
    // makes the residual worse is how a solve wanders off to a pose on the
    // other side of the mechanism and calls it an answer.
    let improved = false;
    // The normal equations are the Jacobian's alone: built once here and
    // damped afresh on each attempt, rather than rebuilt from the Jacobian
    // every time the damping goes up.
    const normal = normalEquations(derivative, f);
    for (let attempt = 0; attempt < MAX_DAMPING_TRIES; attempt++) {
      const step = solveDamped(normal, damping);
      if (step) {
        const candidate = x.map((value, i) => value + step[i]);
        if (candidate.every(Number.isFinite)) {
          const trial = evaluate(candidate);
          if (cost(trial) < error) {
            x = candidate;
            f = trial;
            error = cost(trial);
            damping = Math.max(damping / 3, MIN_DAMPING);
            improved = true;
            break;
          }
        }
      }
      damping *= 5;
    }
    if (!improved) {
      break;
    }
  }

  write(x);
  return worst(f) < TOLERANCE;
}

/** `JᵀJ` and `−Jᵀf`, the two things a damped step is made of. */
interface NormalEquations {
  matrix: number[][];
  rhs: number[];
}

/**
 * The normal equations of one Jacobian, built over its nonzeros only.
 *
 * A constraint row touches two or three joints -- four to six of the columns
 * -- and the rest of the row is zero, so accumulating JᵀJ over every column
 * pair spent the whole solve multiplying zeros: on the gripper's forty-six
 * unknowns it was more than half the cost of every pointer move of a drag.
 */
function normalEquations(jacobian: number[][], f: number[]): NormalEquations {
  const n = jacobian[0]?.length ?? 0;
  const matrix: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  const rhs = new Array(n).fill(0);
  const nonzero: number[] = [];
  for (let row = 0; row < jacobian.length; row++) {
    const entries = jacobian[row];
    nonzero.length = 0;
    for (let i = 0; i < n; i++) if (entries[i] !== 0) nonzero.push(i);
    for (const i of nonzero) {
      const value = entries[i];
      rhs[i] -= value * f[row];
      const target = matrix[i];
      for (const j of nonzero) target[j] += value * entries[j];
    }
  }
  return { matrix, rhs };
}

/**
 * One damped least-squares step: solve `(JᵀJ + λ·diag(JᵀJ)) Δ = −Jᵀf`.
 *
 * Least squares rather than a direct solve even when the system is square,
 * because a mechanism can be redundantly constrained — and scaling the damping
 * by the diagonal rather than by the identity keeps it meaningful when one
 * coordinate's constraints are far stiffer than another's.
 */
function solveDamped({ matrix, rhs }: NormalEquations, damping: number): number[] | undefined {
  const n = rhs.length;
  const damped = matrix.map((row, i) => {
    const copy = row.slice();
    copy[i] += damping * (copy[i] || 1);
    return copy;
  });
  // Cholesky only where the damping makes the matrix definite. Undamped --
  // the least-squares rates -- the matrix is exactly singular at a dead
  // point, and the elimination's pivot floor is what refuses it there; a
  // Cholesky pivot a hair above zero solved through it into a velocity of
  // fifty at a sample where the joint had not moved.
  if (damping === 0) return solveLinear(damped, rhs);
  return solveSymmetric(damped, rhs) ?? solveLinear(damped, rhs);
}

/**
 * Cholesky, for the damped normal matrix, which is symmetric and -- with any
 * damping on its diagonal -- positive definite everywhere the constraints are
 * independent. A sixth of the arithmetic of the full reduction below, which
 * is what makes it worth a second solver: on a drag it is the inner loop.
 * `undefined` where a pivot is not positive, which is the singular case the
 * caller already reads as a toggle, and the elimination gets its turn.
 */
function solveSymmetric(A: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let j = 0; j < n; j++) {
    let diagonal = A[j][j];
    const Lj = L[j];
    for (let k = 0; k < j; k++) diagonal -= Lj[k] * Lj[k];
    if (!(diagonal > 1e-18)) return undefined;
    const root = Math.sqrt(diagonal);
    Lj[j] = root;
    for (let i = j + 1; i < n; i++) {
      const Li = L[i];
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= Li[k] * Lj[k];
      Li[j] = sum / root;
    }
  }
  // L y = b, then Lᵀ x = y.
  const y = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = b[i];
    const Li = L[i];
    for (let k = 0; k < i; k++) sum -= Li[k] * y[k];
    y[i] = sum / Li[i];
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) sum -= L[k][i] * x[k];
    x[i] = sum / L[i][i];
  }
  return x.every(Number.isFinite) ? x : undefined;
}

/**
 * The joints a system's constraints read but do not solve for.
 *
 * For a set driven by a grounded crank these are the moving boundary: the crank
 * pin the actuator placed, and any ground the constraints mention. Listed here
 * rather than at the caller so a new constraint kind cannot quietly acquire a
 * reference that nothing knows to follow.
 */
export function boundaryJoints(system: SimultaneousSystem): string[] {
  const known = new Set(system.unknownIds);
  const found = new Set<string>();
  const note = (...ids: string[]) => {
    for (const id of ids) if (!known.has(id)) found.add(id);
  };
  for (const c of system.constraints) {
    switch (c.kind) {
      case 'distance':
      case 'driven':
      case 'coincident':
        note(c.a, c.b);
        break;
      case 'onLine':
        note(c.point, c.from, c.to);
        break;
      case 'onFixedLine':
        note(c.point);
        break;
      case 'fixedAngle':
        note(c.a1, c.a2, c.b1, c.b2);
        break;
      case 'fixedDirection':
        note(c.a1, c.a2);
        break;
      case 'drivenAngle':
        note(c.pivot, c.reference, c.driven);
        break;
      // Two rows in a body's own frame, and its two anchors can both be joints
      // an earlier step already placed — a body reached at its third joint.
      // No distance row is written between two known anchors, so if this case
      // is missing nothing else names them, and a boundary-driven solve then
      // interpolates a boundary that does not include the joints its own
      // constraints are reading.
      case 'rigidOffset':
        note(c.point, c.from, c.to);
        break;
      default: {
        // Every kind, or the compiler says so. This function exists to stop a
        // new constraint acquiring a reference nothing knows to follow, and it
        // only does that if forgetting one is an error rather than a silence —
        // which is exactly how `rigidOffset` came to be missing from it.
        const unhandled: never = c;
        throw new Error(`boundaryJoints has no case for ${(unhandled as Constraint).kind}`);
      }
    }
  }
  return [...found];
}

/**
 * Where the unknowns are headed when the *boundary* moves, to first order.
 *
 * The same differentiation that gives velocities from a commanded rate, with
 * the boundary joints in the command's place: `F(q, b) = 0` differentiates to
 * `J_q Δq = −J_b Δb`, so the Jacobian that solves the positions also says which
 * way — and how far — the solve is about to go before it is run.
 *
 * That is worth a linear solve because a root finder cannot tell one assembly
 * mode from another, and this can: the answer only belongs to the branch the
 * mechanism is on if it is near the direction the branch was pointing.
 *
 * Returns nothing at a pose where the constraints cannot be differentiated —
 * a dead-center, where the branch has no direction to predict.
 */
export function boundaryTangent(
  system: SimultaneousSystem,
  positions: PositionMap,
  boundaryStep: PositionMap
): PositionMap | undefined {
  const ids = system.unknownIds;
  const moved = [...boundaryStep.keys()];
  const unknownColumns = new Map(ids.map((id, index) => [id, index]));
  const boundaryColumns = new Map(moved.map((id, index) => [id, index]));
  const byBoundary = jacobian(system, positions, boundaryColumns);
  const step = moved.flatMap((id) => boundaryStep.get(id)!);
  const rhs = byBoundary.map((row) => -row.reduce((sum, value, i) => sum + value * step[i], 0));
  const predicted = leastSquares(jacobian(system, positions, unknownColumns), rhs);
  if (!predicted || !predicted.every(Number.isFinite)) {
    return undefined;
  }
  return new Map(ids.map((id, index) => [id, [predicted[index * 2], predicted[index * 2 + 1]]]));
}

/**
 * How each residual moves when the *command* moves, holding the pose still.
 *
 * Only the driven row has one, and this is the whole of what makes velocities
 * available: differentiating `F(q, c) = 0` gives `J q̇ = −F_c ċ`, so the same
 * Jacobian that solves the positions solves the rates, exactly, with no second
 * formulation to disagree with the first.
 */
export function commandDerivative(
  system: SimultaneousSystem,
  positions: PositionMap,
  command: number
): number[] {
  const at = (id: string): number[] => positions.get(id) ?? [0, 0];
  const out: number[] = [];
  for (const c of system.constraints) {
    switch (c.kind) {
      case 'driven':
        out.push(-1);
        break;
      case 'drivenAngle': {
        const [px, py] = at(c.pivot);
        const [rx, ry] = at(c.reference);
        const [dx, dy] = at(c.driven);
        const ax = rx - px;
        const ay = ry - py;
        const wx = dx - px;
        const wy = dy - py;
        const arm = Math.hypot(ax, ay) || 1;
        const cross = ax * wy - ay * wx;
        const dot = ax * wx + ay * wy;
        out.push((-cross * Math.sin(command) - dot * Math.cos(command)) / arm);
        break;
      }
      // Two-row constraints, neither of which the command appears in. The
      // count is what matters: this vector is indexed by residual row, so a
      // single zero here would shift every row after it against the Jacobian.
      case 'coincident':
      case 'rigidOffset':
        out.push(0, 0);
        break;
      default:
        out.push(0);
        break;
    }
  }
  return out;
}

/**
 * Whether a least-squares answer actually satisfies the rows it was fitted to.
 *
 * It need not. Least squares returns the nearest thing to a solution whether
 * or not one exists, so rows that disagree -- a mechanism with more
 * constraints than freedoms, redundant in the count but not in the geometry --
 * come back with a confident vector that solves none of them. Reported as
 * rates, that is a velocity field nothing in the drawing is moving at.
 *
 * Relative, because the rows are in model units per second and a drawing can
 * be any size; the floor keeps a mechanism standing still from being judged
 * against nothing.
 */
function solves(matrix: number[][], answer: number[], rhs: number[]): boolean {
  let worst = 0;
  let scale = 0;
  for (let row = 0; row < matrix.length; row++) {
    const got = matrix[row].reduce((sum, value, column) => sum + value * answer[column], 0);
    worst = Math.max(worst, Math.abs(got - rhs[row]));
    scale = Math.max(scale, Math.abs(got), Math.abs(rhs[row]));
  }
  return worst <= Math.max(scale, 1) * 1e-6;
}

/** Least squares: solve `JᵀJ x = Jᵀ b`, which is the undamped `solveDamped`. */
function leastSquares(matrix: number[][], rhs: number[]): number[] | undefined {
  const negated = rhs.map((value) => -value);
  return solveDamped(normalEquations(matrix, negated), 0);
}

/**
 * Velocities and accelerations of the solved joints, by differentiating the
 * constraints the positions came from.
 *
 * Two things can move a mechanism this way, and a coupled partition has both.
 * A *command* is a scalar the drive advances -- a ram's length, a pin's angle
 * -- and appears in one row. A *boundary* is a body an earlier step has
 * already placed, whose joints are known coordinates rather than unknowns; a
 * grounded crank is the ordinary case, and the grounds themselves are the
 * degenerate one. Differentiating `F(q, b, c) = 0` in time gives

 *     J_q qdot = -J_b bdot - F_c cdot
 *
 * for the rates, and once more, with the input rate held constant,
 *
 *     J_q qddot = -gamma - J_b bddot
 *
 * where `gamma` is everything the motion itself contributes and comes from
 * `secondOrderTerms`, in closed form. Analytic in space *and* in time: this
 * used to difference three terms along a step, and no step size is right for
 * every drawing -- see the note on `secondOrderTerms` for what that cost.
 *
 * Returns nothing when the constraints cannot be differentiated at this pose --
 * a toggle, where the rates are genuinely undefined rather than merely awkward
 * -- and nothing when the answer does not satisfy the rows it was fitted to.
 */
export function constraintRates(
  system: SimultaneousSystem,
  positions: PositionMap,
  command: number,
  commandRate: number,
  boundary?: BoundaryMotion
):
  | { velocity: Map<string, [number, number]>; acceleration: Map<string, [number, number]> }
  | undefined {
  const ids = system.unknownIds;
  const columnOf = new Map(ids.map((id, index) => [id, index]));
  // A pose where the constraints have no independent answer -- a toggle, or an
  // unknown no row mentions -- has no rates either, and least squares would
  // hand back a plausible one anyway. Asked at the pose and the command in
  // hand, not at the one the mechanism was admitted at.
  if (!hasFullColumnRank(system, positions, command)) {
    return undefined;
  }
  const derivative = jacobian(system, positions, columnOf, command);
  const byCommand = commandDerivative(system, positions, command);

  // The prescribed part of the motion: joints an earlier step placed, whose
  // rates are known before this system is asked anything. Empty, or all zeros,
  // for a drawing whose only boundary is the ground -- which is every
  // mechanism the command path was written for, so those come through this
  // arithmetic unchanged.
  // Only the ones the constraints actually read. A prescribed point no row
  // mentions contributes nothing to any residual, so its rate belongs in the
  // *output* and nowhere in the arithmetic -- and left in, it still sets the
  // scale of the differencing step below, so a fast witness bolted to a slow
  // mechanism shortens that step until the difference is noise. It cannot
  // change the answer, so it must not be allowed to.
  const referenced = boundary ? new Set(boundaryJoints(system)) : undefined;
  const carriedIds = boundary
    ? [...boundary.velocity.keys()].filter((id) => !columnOf.has(id) && referenced!.has(id))
    : [];
  const carriedColumns = new Map(carriedIds.map((id, index) => [id, index]));
  const carriedRate = carriedIds.flatMap((id) => boundary!.velocity.get(id) ?? [0, 0]);
  const carriedAccel = carriedIds.flatMap((id) => boundary!.acceleration.get(id) ?? [0, 0]);
  /** `J_b` at a pose: how each residual moves when the boundary does. */
  const byBoundaryAt = (pose: PositionMap, at: number): number[][] | undefined =>
    carriedIds.length ? jacobian(system, pose, carriedColumns, at) : undefined;
  const carriedBy = (matrix: number[][] | undefined, vector: number[], row: number): number =>
    matrix ? matrix[row].reduce((sum, value, index) => sum + value * vector[index], 0) : 0;
  const byBoundary = byBoundaryAt(positions, command);

  // `J_q qdot = -J_b bdot - F_c cdot`. The minus is the whole of the sign
  // convention, and a test that only ever compares speeds cannot see it.
  const velocityRhs = byCommand.map(
    (value, row) => -value * commandRate - carriedBy(byBoundary, carriedRate, row)
  );
  const rates = leastSquares(derivative, velocityRhs);
  if (!rates || !rates.every(Number.isFinite) || !solves(derivative, rates, velocityRhs)) {
    return undefined;
  }

  // Everything the motion itself contributes to the second derivative, in one
  // exact term. No step, and so no step to get wrong: `gamma` covers the crank
  // turning, the boundary moving and the command advancing together, and it is
  // differentiated rather than differenced.
  const alongTheMotion: PositionMap = new Map(boundary?.velocity ?? []);
  ids.forEach((id, index) => alongTheMotion.set(id, [rates[index * 2], rates[index * 2 + 1]]));
  const gamma = secondOrderTerms(system, positions, alongTheMotion, command, commandRate);

  // `J_q qddot = -gamma - J_b bddot`, the command's own second derivative
  // being zero at a constant input rate. The boundary's acceleration is a term
  // of its own: a crank at constant speed still has one, pointing at its
  // pivot.
  const rhs = derivative.map((_, row) => -(gamma[row] + carriedBy(byBoundary, carriedAccel, row)));
  const accelerations = leastSquares(derivative, rhs);
  if (
    !accelerations ||
    !accelerations.every(Number.isFinite) ||
    !solves(derivative, accelerations, rhs)
  ) {
    return undefined;
  }

  const velocity = new Map<string, [number, number]>();
  const acceleration = new Map<string, [number, number]>();
  ids.forEach((id, index) => {
    velocity.set(id, [rates[index * 2], rates[index * 2 + 1]]);
    acceleration.set(id, [accelerations[index * 2], accelerations[index * 2 + 1]]);
  });
  return { velocity, acceleration };
}
