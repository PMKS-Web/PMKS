import { Joint, PrisJoint, RealJoint } from '../joint';
import { Link } from '../link';
import { BodyAssignment, WORLD } from './bodies';

/**
 * How many freedoms the drawing actually has, asked of its geometry.
 *
 * Gruebler's equation counts bodies and joints. It cannot see that two
 * constraints say the same thing, so it subtracts for both -- and a linkage
 * whose redundancy is *geometric* rather than topological comes out one or more
 * too low. The case is drawn all the time here: a parallelogram with a third
 * parallel crank counts as zero and turns perfectly well, because the third
 * crank repeats what the first two already said.
 *
 * The first thing to ask the geometry is the rank of the constraint Jacobian:
 *
 *     freedoms at this instant = (coordinates of the moving bodies) - rank(J)
 *
 * Each moving body carries three coordinates and each joint writes two rows
 * saying what it forbids. Where two rows say the same thing the rank does not
 * rise, which is the arithmetic Gruebler cannot do.
 *
 * **That answer alone is not enough, and believing it is the trap.** A rank
 * deficiency means the linkage can move *at this instant*; it does not mean it
 * can go anywhere. A slider-crank whose coupler is welded to its block, drawn
 * with the crank square to the slot, is the example: the block's line and the
 * crank pin's circle touch there, so first order says they agree and the second
 * order says they part company immediately. The thing is rigid, and reporting
 * one freedom would set a solver tearing it apart.
 *
 * So every freedom the rank finds is put to a second question -- step along it
 * and see whether the constraints can be brought back together -- and only the
 * ones that survive are counted. A redundancy that holds along a whole motion,
 * like the parallelogram's, survives; a tangency does not.
 */
export function mobilityFromGeometry(
  joints: Joint[],
  links: Link[],
  assignment: BodyAssignment
): number | undefined {
  const system = constraintSystemOf(joints, links, assignment);
  return system ? freedomsOf(system) : undefined;
}

/**
 * The drawing written as coordinates and what its joints forbid, so a caller can
 * ask about an edit before anyone makes it.
 *
 * `mobilityFromGeometry` asks one question of this; `free-motion.ts` asks
 * several -- which parts still move with the input held, and whether grounding
 * or ungrounding one joint would leave exactly one freedom -- by adding a hold,
 * or building the system again for the drawing an edit would leave, and counting
 * again, never by touching a joint.
 */
export interface ConstraintSystem {
  /** Three coordinates for every moving body. */
  readonly width: number;
  /** How far the drawing reaches, so every tolerance means the same at any scale. */
  readonly reach: number;
  /**
   * For each moving body, in column order, the length its turn is read
   * across, so a turn and a slide can be compared as distances.
   */
  readonly levers: readonly number[];
  /** What every joint forbids, as the drawing stands. */
  readonly constraints: Constraint[];
  /** Where a body's coordinates sit in the vector; the world has none. */
  bodyAt(body: string): Body;
}

/** Undefined where there is nothing to ask: no moving body, or nothing joined. */
export function constraintSystemOf(
  joints: Joint[],
  links: Link[],
  assignment: BodyAssignment,
  rotates: (joint: PrisJoint) => boolean = (joint) => joint.rotates
): ConstraintSystem | undefined {
  const bodies = [...assignment.movingBodies];
  if (bodies.length === 0) return undefined;
  const column = new Map(bodies.map((body, index) => [body, index * 3]));

  // Each body turns about its own joints' average rather than about the origin.
  // A body's turn column is its joints' offsets from that point, so a drawing
  // sitting far from the origin would otherwise have turn columns hundreds of
  // times the size of its translation columns and the rank test would be
  // reading rounding noise.
  const frame = framesOf(links, assignment);
  const bodyAt = (body: string): Body => ({
    at: column.get(body),
    pivot: frame.get(body)?.pivot ?? { x: 0, y: 0 },
    length: frame.get(body)?.length ?? 0,
  });

  const constraints = constraintsOf(joints, assignment, bodyAt, rotates);
  if (constraints.length === 0) return undefined;
  const reach = reachOf(links);
  const levers = bodies.map((body) => frame.get(body)?.length || reach);
  return { width: bodies.length * 3, reach, levers, constraints, bodyAt };
}

/**
 * How many freedoms these constraints leave that the linkage can actually take.
 *
 * Every freedom the rank finds is put to a second question -- step along it and
 * see whether the constraints can be brought back together -- and only the ones
 * that survive are counted.
 */
export function freedomsOf(
  system: ConstraintSystem,
  constraints: Constraint[] = system.constraints
): number {
  const { width, reach } = system;
  const rows = constraints.flatMap((one) => rowsFor(one, width, reach));
  const free = freeBasis(rows, system);
  if (free.length === 0) return 0;

  const oneByOne = free.filter((direction) =>
    survivesSecondOrder(direction, constraints, rows, reach, width)
  ).length;
  // Never fewer than the basis vectors that survive on their own, which is
  // what the one-at-a-time question answers where it answers at all; the
  // subspace question is what finds a motion the elimination happened to
  // hand back mixed with a tangency.
  return Math.max(
    oneByOne,
    survivingSubspace(free, constraints, rows, reach, width, system.levers)
  );
}

/**
 * The directions these constraints leave free to first order, each with the
 * verdict of the second-order test on its own.
 */
export function freeDirectionsOf(
  system: ConstraintSystem,
  constraints: Constraint[] = system.constraints
): { direction: number[]; survives: boolean }[] {
  const { width, reach } = system;
  const rows = constraints.flatMap((one) => rowsFor(one, width, reach));
  return freeBasis(rows, system).map((direction) => ({
    direction,
    survives: survivesSecondOrder(direction, constraints, rows, reach, width),
  }));
}

/**
 * The freedoms the rows leave, as directions square to each other once a turn
 * is read as the distance it carries the body.
 *
 * Elimination hands back *a* basis, and which one depends on the order the
 * bodies happened to be listed in. Some orders give two vectors that are
 * nearly the same large motion, one of them carrying a sliver of a freedom
 * that dies at second order: the sliver's gap is far under a thousandth of the
 * motion's, so that vector passed the one-at-a-time test and a gripper whose
 * jaws only tilt at first order counted two freedoms in one link order and one
 * in every other. Directions square to each other cannot both be nearly one
 * motion, so the count no longer depends on the order.
 */
function freeBasis(rows: number[][], system: ConstraintSystem): number[][] {
  const weight = (k: number): number => (k % 3 === 2 ? system.levers[Math.floor(k / 3)] : 1);
  const kept: number[][] = [];
  for (const direction of nullSpace(rows, system.width)) {
    const weighted = direction.map((value, k) => value * weight(k));
    const raw = Math.hypot(...weighted);
    removeAlong(weighted, kept);
    const length = Math.hypot(...weighted);
    // Elimination's vectors are independent, so this skips only rounding dust.
    if (length <= raw * 1e-9) continue;
    kept.push(weighted.map((value) => value / length));
  }
  return kept.map((unit) => unit.map((value, k) => value / weight(k)));
}

/**
 * Takes out of `vector`, in place, its part along each of the orthonormal
 * `basis`. Twice over: one pass leaves behind a part of a nearly parallel
 * vector, which is exactly the case the callers are here to catch.
 */
function removeAlong(vector: number[], basis: number[][]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (const unit of basis) {
      const along = unit.reduce((total, value, index) => total + value * vector[index], 0);
      for (let index = 0; index < vector.length; index++) vector[index] -= along * unit[index];
    }
  }
}

/** How fast a body's copy of a point moves along a free direction, to first order. */
export function pointMotion(
  body: Body,
  at: { x: number; y: number },
  direction: number[]
): { x: number; y: number } {
  if (body.at === undefined) return { x: 0, y: 0 };
  const turn = direction[body.at + 2];
  return {
    x: direction[body.at] - turn * (at.y - body.pivot.y),
    y: direction[body.at + 1] + turn * (at.x - body.pivot.x),
  };
}

/** Holds two bodies' angle to each other: a pin input, held still. */
export function holdTurn(a: Body, b: Body): Constraint {
  return { kind: 'turn', a, b };
}

/** Holds a rider where it is along its slot: a slider or cylinder input, held still. */
export function holdSlide(
  at: { x: number; y: number },
  rider: Body,
  carrier: Body,
  angle: number
): Constraint {
  return { kind: 'along', at, rider, carrier, angle };
}

/**
 * How many of the freedoms survive together, when none survives alone.
 *
 * The elimination hands back *a* basis of the freedoms, not the natural one.
 * A parallelogram drawn with its cranks lying along the coupler has two
 * first-order freedoms -- translate the coupler, and turn it -- and only the
 * translation goes anywhere. Handed back as translate-plus-turn and
 * translate-minus-turn, each dies at second order on its own and the count
 * came out zero for a linkage that runs.
 *
 * The second-order gap is a quadratic in the freedom taken, so the part of it
 * no correction can close is a vector-valued quadratic q on the freedoms, and
 * a motion the linkage can take is a direction q vanishes on. Those need not
 * be basis directions, so each pair of basis vectors is searched round its
 * plane for a root; the directions found, with any basis vector that survives
 * alone, are then asked how many of them go together -- the largest subspace
 * the bilinear form of q vanishes on, which is its radical restricted to them.
 * The form is recovered from the gaps by polarization.
 */
function survivingSubspace(
  free: number[][],
  constraints: Constraint[],
  rows: number[][],
  reach: number,
  width: number,
  levers: readonly number[]
): number {
  const steps = free.map((direction) => scaledStep(direction, constraints, reach));
  if (steps.some((step) => step === undefined)) return 0;
  const count = steps.length;
  const gapOf = (d: number[]): number[] =>
    constraints.flatMap((constraint) => residual(constraint, d, reach));
  const leftOver = (d: number[]): number[] => outsideRangeVector(gapOf(d), rows, width);
  const norm = (v: number[]): number => Math.hypot(...v);

  // The rule the one-at-a-time test applies, kept: a leftover under a
  // thousandth of the gap it came from is a closable gap, and one under the
  // arithmetic's own noise is nothing at all.
  let scale = reach * 1e-12;
  const self = steps.map((step) => leftOver(step!));
  const pair: number[][][] = steps.map(() => []);
  for (let i = 0; i < count; i++) {
    scale = Math.max(scale, norm(gapOf(steps[i]!)) * 1e-3);
    pair[i][i] = self[i];
    for (let j = i + 1; j < count; j++) {
      const both = sum(steps[i]!, steps[j]!);
      scale = Math.max(scale, norm(gapOf(both)) * 1e-3);
      const mixed = leftOver(both).map((value, k) => (value - self[i][k] - self[j][k]) / 2);
      pair[i][j] = mixed;
      pair[j][i] = mixed;
    }
  }
  // The form on any two directions, by bilinearity over the basis.
  const form = (a: number[], b: number[]): number[] => {
    const out = new Array<number>(self[0]?.length ?? 0).fill(0);
    for (let i = 0; i < count; i++) {
      if (a[i] === 0) continue;
      for (let j = 0; j < count; j++) {
        if (b[j] === 0) continue;
        const v = pair[i][j];
        for (let k = 0; k < out.length; k++) out[k] += a[i] * b[j] * v[k];
      }
    }
    return out;
  };
  const vanishes = (v: number[]): boolean => norm(v) <= scale;
  // Whether a direction, taken as the displacement it is, actually goes: the
  // one-at-a-time rule applied to it directly, rather than to the polarized
  // form, whose rounding a near-root can hide under.
  const displacement = (c: number[]): number[] => {
    const d = new Array<number>(width).fill(0);
    for (let i = 0; i < count; i++) {
      if (c[i] === 0) continue;
      const step = steps[i]!;
      for (let k = 0; k < width; k++) d[k] += c[i] * step[k];
    }
    return d;
  };
  const goes = (c: number[]): boolean => {
    const d = displacement(c);
    const size = norm(gapOf(d));
    if (size <= reach * 1e-12) return true;
    return norm(leftOver(d)) <= size * 1e-3;
  };

  // Directions q vanishes on: basis vectors on their own, and roots in each
  // pair's plane, found by scanning the half-turn and refining the best.
  //
  // Only directions that add something are kept. Where two surviving freedoms
  // go together, q vanishes on their whole plane and the scan's root there is
  // just a mix of the two; kept, it raised the radical's dimension by one, and
  // three bars spinning on one pivot counted four. Whether a direction adds
  // something is asked of the motion it is, with a turn read as the distance
  // it carries its body -- not of its coefficients, which mean different
  // amounts of motion for each basis vector.
  const found: number[][] = [];
  const spanned: number[][] = [];
  const weight = (k: number): number => (k % 3 === 2 ? levers[Math.floor(k / 3)] : 1);
  const addDirection = (c: number[]): void => {
    const motion = displacement(c).map((value, k) => value * weight(k));
    const size = norm(motion);
    if (size === 0) return;
    const rest = motion.map((value) => value / size);
    removeAlong(rest, spanned);
    const left = norm(rest);
    // A root refined on a nearly flat minimum lands within a thousandth of
    // the motions already found, not on them.
    if (left <= 1e-3) return;
    spanned.push(rest.map((value) => value / left));
    found.push(c);
  };
  const unit = (i: number): number[] => {
    const c = new Array<number>(count).fill(0);
    c[i] = 1;
    return c;
  };
  for (let i = 0; i < count; i++) if (goes(unit(i))) addDirection(unit(i));
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const at = (theta: number): number[] => {
        const c = new Array<number>(count).fill(0);
        c[i] = Math.cos(theta);
        c[j] = Math.sin(theta);
        return c;
      };
      const size = (theta: number): number => norm(form(at(theta), at(theta)));
      let best = 0;
      let bestSize = Infinity;
      let worstSize = 0;
      for (let step = 0; step < 180; step++) {
        const theta = (step * Math.PI) / 180;
        const value = size(theta);
        if (value < bestSize) {
          bestSize = value;
          best = theta;
        }
        worstSize = Math.max(worstSize, value);
      }
      let low = best - Math.PI / 180;
      let high = best + Math.PI / 180;
      for (let pass = 0; pass < 40; pass++) {
        const a = low + (high - low) * 0.382;
        const b = low + (high - low) * 0.618;
        if (size(a) < size(b)) high = b;
        else low = a;
      }
      const root = (low + high) / 2;
      const c = at(root);
      // A root is where the form actually vanishes on this circle -- small
      // against the most it reaches anywhere on it -- and not merely where
      // it is small against the gap: a direction that is nearly all of a
      // genuine motion with a hair of a dying one has a leftover of the
      // hair's square under a gap of the motion's size, and the relative
      // test alone let every such direction through, which counted a jaw
      // held by two rails as free to tilt. A root that is one of the basis
      // directions was already counted; any other has to go as a
      // displacement in its own right as well.
      const vanishesOnCircle = size(root) <= Math.max(scale, worstSize * 1e-3);
      if (vanishesOnCircle && Math.abs(c[i]) > 1e-9 && Math.abs(c[j]) > 1e-9 && goes(c)) {
        addDirection(c);
      }
    }
  }
  if (found.length === 0) return 0;

  // How many of the found directions go together: the radical of the form
  // restricted to them. c is in it when Σ_p c_p B(f_p, f_q) = 0 for every q.
  const system: number[][] = [];
  const length = self[0]?.length ?? 0;
  for (let q = 0; q < found.length; q++) {
    const columns = found.map((f) => {
      const v = form(f, found[q]);
      return vanishes(v) ? v.map(() => 0) : v;
    });
    for (let k = 0; k < length; k++) {
      const row = columns.map((v) => v[k]);
      if (row.some((value) => value !== 0)) system.push(row);
    }
  }
  const together = system.length === 0 ? found.length : nullSpace(system, found.length).length;
  return Math.min(count, Math.max(1, together));
}

function sum(a: number[], b: number[]): number[] {
  return a.map((value, index) => value + b[index]);
}

/** The bodies a constraint ties together. */
function bodiesOf(constraint: Constraint): Body[] {
  return constraint.kind === 'pin' || constraint.kind === 'turn'
    ? [constraint.a, constraint.b]
    : [constraint.rider, constraint.carrier];
}

/**
 * A freedom scaled so the step moves the drawing by a thousandth of its own
 * size, whatever units it is drawn in and however the freedom mixes turning
 * with sliding; undefined for a direction that moves nothing.
 */
function scaledStep(
  direction: number[],
  constraints: Constraint[],
  reach: number
): number[] | undefined {
  const worst = largestMotion(direction, constraints);
  if (worst === 0) return undefined;
  const step = (reach * 1e-3) / worst;
  return direction.map((value) => value * step);
}

/**
 * How far a freedom moves any body, to first order: its slide plus its turn
 * times a lever arm.
 *
 * The arm is the farthest point the constraints put on the body, because that
 * is where a turn shows. A body whose every constrained point sits at or next
 * to its pivot -- a bar pinned to ground at its middle -- has no such point, so
 * the arm is never taken as less than a thousandth of the body's own length.
 * Measured at the pin alone the turn moved nothing, and a bar that spins
 * freely counted as rigid.
 */
function largestMotion(direction: number[], constraints: Constraint[]): number {
  const arms = new Map<number, { body: Body; arm: number }>();
  for (const constraint of constraints) {
    // A held turn has no point of its own; its bodies' motion is measured at
    // the points the other constraints put them.
    if (constraint.kind === 'turn') continue;
    for (const body of bodiesOf(constraint)) {
      if (body.at === undefined) continue;
      const arm = Math.hypot(constraint.at.x - body.pivot.x, constraint.at.y - body.pivot.y);
      arms.set(body.at, { body, arm: Math.max(arm, arms.get(body.at)?.arm ?? 0) });
    }
  }
  let worst = 0;
  for (const [at, { body, arm }] of arms) {
    // Floored rather than switched: a pin a hair off the middle must not turn
    // a step of a thousandth of the drawing into thousands of radians.
    const lever = Math.max(arm, body.length * 1e-3);
    const spin = Math.abs(direction[at + 2]) * lever;
    worst = Math.max(worst, Math.hypot(direction[at], direction[at + 1]) + spin);
  }
  return worst;
}

/** A body's place in the coordinate vector; `at` undefined is the world, which is fixed. */
export interface Body {
  at: number | undefined;
  pivot: { x: number; y: number };
  /** The farthest of the body's joints from its pivot; zero for the world. */
  length: number;
}

export type Constraint =
  | { kind: 'pin'; at: { x: number; y: number }; a: Body; b: Body }
  /** Two bodies may not turn against each other: a driven pin, held. */
  | { kind: 'turn'; a: Body; b: Body }
  /** A rider may not move along its slot: a driven slider, held. */
  | {
      kind: 'along';
      at: { x: number; y: number };
      rider: Body;
      carrier: Body;
      angle: number;
    }
  | {
      kind: 'slide';
      at: { x: number; y: number };
      /**
       * The body that rides the slot. It used to be the zero-length block, and
       * is the rider itself now that a slider is one joint -- which is also why
       * it is always a body that exists: the block was a body only because it
       * was a link, and a joint could not carry a rotation column.
       */
      rider: Body;
      carrier: Body;
      angle: number;
      /**
       * Whether the rider may turn against the slot: a Pin-in-slot may, a Slide
       * may not. It decides whether this joint writes one row or two, which is
       * the whole difference between a two-freedom joint and a one-freedom one.
       */
      rotates: boolean;
    };

/**
 * The point each body turns about -- the average of the joints on it -- and how
 * far its joints reach from there.
 */
function framesOf(
  links: Link[],
  assignment: BodyAssignment
): Map<string, { pivot: { x: number; y: number }; length: number }> {
  const points = new Map<string, { x: number; y: number }[]>();
  for (const link of links) {
    const body = assignment.bodyOf(link);
    if (body === WORLD) continue;
    const on = points.get(body) ?? [];
    for (const joint of link.joints) on.push({ x: joint.x, y: joint.y });
    points.set(body, on);
  }
  return new Map(
    [...points].map(([body, on]) => {
      const n = Math.max(on.length, 1);
      const pivot = {
        x: on.reduce((total, at) => total + at.x, 0) / n,
        y: on.reduce((total, at) => total + at.y, 0) / n,
      };
      const length = Math.max(0, ...on.map((at) => Math.hypot(at.x - pivot.x, at.y - pivot.y)));
      return [body, { pivot, length }];
    })
  );
}

/** How far the drawing reaches, for a step size that means the same at any scale. */
function reachOf(links: Link[]): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const link of links) {
    for (const joint of link.joints) {
      minX = Math.min(minX, joint.x);
      maxX = Math.max(maxX, joint.x);
      minY = Math.min(minY, joint.y);
      maxY = Math.max(maxY, joint.y);
    }
  }
  const span = Math.hypot(maxX - minX, maxY - minY);
  return Number.isFinite(span) && span > 0 ? span : 1;
}

/**
 * What every joint forbids.
 *
 * A pin says two bodies' copies of one point move together, and says nothing
 * about turning: one freedom, two rows. A slider says its rider may not leave
 * the slot, and -- only if it is a Slide -- may not turn in it either. So a
 * Slide is a one-freedom joint and writes two rows like a pin, while a
 * Pin-in-slot keeps two freedoms and writes one. That is the same split
 * Gruebler's count makes between a full joint and a half one.
 */
function constraintsOf(
  joints: Joint[],
  assignment: BodyAssignment,
  bodyAt: (body: string) => Body,
  rotates: (joint: PrisJoint) => boolean
): Constraint[] {
  const constraints: Constraint[] = [];
  for (const joint of joints) {
    if (!(joint instanceof RealJoint)) continue;
    const meeting = [...assignment.bodiesAt(joint)];
    if (meeting.length < 2) continue;
    const at = { x: joint.x, y: joint.y };

    if (joint instanceof PrisJoint) {
      const pair = slidePair(joint, assignment, bodyAt);
      if (pair) {
        constraints.push({
          kind: 'slide',
          at,
          rider: pair.rider,
          carrier: pair.carrier,
          angle: pair.angle,
          rotates: rotates(joint),
        });
        // Anything else riding here is pinned to the first rider, and the count
        // stays the k-1 pairings Gruebler charges for.
        for (const other of pair.alsoHere) {
          constraints.push({ kind: 'pin', at, a: pair.rider, b: bodyAt(other) });
        }
        continue;
      }
    }

    const [anchor, ...others] = meeting;
    for (const other of others) {
      constraints.push({ kind: 'pin', at, a: bodyAt(anchor), b: bodyAt(other) });
    }
  }
  return constraints;
}

/**
 * The two sides of a sliding joint, and the direction of the slot between them.
 *
 * The slot belongs to whatever it is cut into: the world for a fixed guide, the
 * carrier for a floating one. Whatever else meets there rides it.
 *
 * The slot's direction is read as it *is*, not from the angle stored on the
 * joint: a floating slot's direction lives in the two joints it is cut between,
 * and the stored angle is only what a grounded guide keeps. Read the stored one
 * and a slanted slot in a lever counts as a horizontal one, which let a pin ride
 * straight through the side of its slot and reported a freedom the drawing does
 * not have.
 */
function slidePair(
  joint: PrisJoint,
  assignment: BodyAssignment,
  bodyAt: (body: string) => Body
): { rider: Body; carrier: Body; angle: number; alsoHere: string[] } | undefined {
  const meeting = [...assignment.bodiesAt(joint)];
  if (meeting.length < 2) return undefined;
  const carrierBody = joint.ground
    ? WORLD
    : joint.carrier
      ? assignment.bodyOf(joint.carrier)
      : undefined;
  // A slot cut into a body the caller has let go of holds nothing: whatever
  // rides it is left pinned to each other at the joint, and nothing more.
  if (carrierBody === undefined || !meeting.includes(carrierBody)) return undefined;
  const rest = meeting.filter((body) => body !== carrierBody);
  if (rest.length === 0) return undefined;
  const [rider, ...alsoHere] = rest;
  return {
    rider: bodyAt(rider),
    carrier: bodyAt(carrierBody),
    angle: joint.slotAngle,
    alsoHere,
  };
}

/**
 * All residual rows measure lengths. An angle constraint is weighted by the
 * drawing's reach, so a small angle cannot masquerade as a negligible error
 * just because the drawing is stored in model units rather than user units.
 */
function rowsFor(constraint: Constraint, width: number, angularScale: number): number[][] {
  const row = () => new Array<number>(width).fill(0);
  const arm = (body: Body, at: { x: number; y: number }) => ({
    x: at.x - body.pivot.x,
    y: at.y - body.pivot.y,
  });

  if (constraint.kind === 'pin') {
    const inX = row();
    const inY = row();
    for (const [body, sign] of [
      [constraint.a, 1],
      [constraint.b, -1],
    ] as const) {
      if (body.at === undefined) continue;
      const r = arm(body, constraint.at);
      inX[body.at] += sign;
      inX[body.at + 2] += -sign * r.y;
      inY[body.at + 1] += sign;
      inY[body.at + 2] += sign * r.x;
    }
    return [inX, inY];
  }

  if (constraint.kind === 'turn') {
    const turning = row();
    if (constraint.a.at !== undefined) turning[constraint.a.at + 2] += 1;
    if (constraint.b.at !== undefined) turning[constraint.b.at + 2] -= 1;
    return [turning.map((value) => value * angularScale)];
  }

  if (constraint.kind === 'along') {
    const directionX = Math.cos(constraint.angle);
    const directionY = Math.sin(constraint.angle);
    const along = row();
    for (const [body, sign] of [
      [constraint.rider, 1],
      [constraint.carrier, -1],
    ] as const) {
      if (body.at === undefined) continue;
      const r = arm(body, constraint.at);
      along[body.at] += sign * directionX;
      along[body.at + 1] += sign * directionY;
      along[body.at + 2] += sign * (directionY * r.x - directionX * r.y);
    }
    return [along];
  }

  const normalX = -Math.sin(constraint.angle);
  const normalY = Math.cos(constraint.angle);
  const across = row();
  const turning = row();
  for (const [body, sign] of [
    [constraint.rider, 1],
    [constraint.carrier, -1],
  ] as const) {
    if (body.at === undefined) continue;
    const r = arm(body, constraint.at);
    across[body.at] += sign * normalX;
    across[body.at + 1] += sign * normalY;
    across[body.at + 2] += sign * (normalY * r.x - normalX * r.y);
    turning[body.at + 2] += sign;
  }
  // A Pin-in-slot forbids leaving the slot and nothing else. Writing the
  // turning row for it as well would charge it as a one-freedom joint, which
  // is what the block used to absorb: the block could not turn, and the rider
  // got its freedom back through the pin they shared. With the block gone there
  // is no second joint to give it back, so the row has to go instead.
  return constraint.rotates ? [across] : [across, turning.map((value) => value * angularScale)];
}

/** Where a body's copy of a point ends up after a displacement is applied. */
function moved(body: Body, at: { x: number; y: number }, d: number[]): { x: number; y: number } {
  if (body.at === undefined) return at;
  const turn = d[body.at + 2];
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const rx = at.x - body.pivot.x;
  const ry = at.y - body.pivot.y;
  return {
    x: body.pivot.x + d[body.at] + rx * cos - ry * sin,
    y: body.pivot.y + d[body.at + 1] + rx * sin + ry * cos,
  };
}

/** How far apart a constraint's two sides really are, after a displacement. */
function residual(constraint: Constraint, d: number[], angularScale: number): number[] {
  if (constraint.kind === 'pin') {
    const a = moved(constraint.a, constraint.at, d);
    const b = moved(constraint.b, constraint.at, d);
    return [a.x - b.x, a.y - b.y];
  }
  const turnOf = (body: Body) => (body.at === undefined ? 0 : d[body.at + 2]);
  if (constraint.kind === 'turn') {
    return [(turnOf(constraint.a) - turnOf(constraint.b)) * angularScale];
  }
  if (constraint.kind === 'along') {
    const angle = constraint.angle + turnOf(constraint.carrier);
    const rider = moved(constraint.rider, constraint.at, d);
    const carrier = moved(constraint.carrier, constraint.at, d);
    return [Math.cos(angle) * (rider.x - carrier.x) + Math.sin(angle) * (rider.y - carrier.y)];
  }
  // The slot turns with the body it is cut into, so the direction across it
  // does too -- reading it as fixed is what makes a floating slot look rigid.
  const carrierTurn = constraint.carrier.at === undefined ? 0 : d[constraint.carrier.at + 2];
  const angle = constraint.angle + carrierTurn;
  const normalX = -Math.sin(angle);
  const normalY = Math.cos(angle);
  const rider = moved(constraint.rider, constraint.at, d);
  const carrier = moved(constraint.carrier, constraint.at, d);
  const riderTurn = constraint.rider.at === undefined ? 0 : d[constraint.rider.at + 2];
  const across = normalX * (rider.x - carrier.x) + normalY * (rider.y - carrier.y);
  // One entry per row `rowsFor` wrote, or the second-order test reads a
  // Pin-in-slot's gap against a Slide's Jacobian and compares vectors of
  // different lengths -- which comes back as a freedom that dies for no reason.
  return constraint.rotates ? [across] : [across, (riderTurn - carrierTurn) * angularScale];
}

/**
 * Whether a freedom the rank found is one the linkage can actually take.
 *
 * Step a little way along it and the constraints come apart by an amount that
 * is second order in the step. If some first-order correction can close that
 * gap again, the motion continues and the freedom is real. If the gap has a
 * part no correction can reach -- a part outside the range of the Jacobian --
 * the linkage was touching, not moving, and the freedom dies at the pose it was
 * found in.
 */
function survivesSecondOrder(
  direction: number[],
  constraints: Constraint[],
  rows: number[][],
  reach: number,
  width: number
): boolean {
  // Scaled so the step moves the drawing by a thousandth of its own size.
  const displaced = scaledStep(direction, constraints, reach);
  if (!displaced) return false;

  const gap = constraints.flatMap((constraint) => residual(constraint, displaced, reach));
  const size = Math.hypot(...gap);
  // The step closed nothing: the freedom is exact to the precision of the
  // arithmetic, which is what a genuine motion looks like.
  const noise = reach * 1e-12;
  if (size <= noise) return true;

  const leftOver = outsideRange(gap, rows, width);
  return leftOver <= size * 1e-3;
}

/**
 * How much of a gap no first-order correction can close.
 *
 * The columns of the Jacobian span everything a correction can reach, so what
 * is left after projecting the gap onto that span is what the linkage cannot
 * fix. The columns have to be made orthogonal to each other first: subtracting
 * each in turn without that leaves a part of the span behind and reports a
 * genuine motion as a tangency, which is the whole answer inverted.
 */
function outsideRange(gap: number[], rows: number[][], width: number): number {
  return Math.hypot(...outsideRangeVector(gap, rows, width));
}

/** The part of a gap outside the Jacobian's range, as the vector it is. */
function outsideRangeVector(gap: number[], rows: number[][], width: number): number[] {
  const size = Math.hypot(...gap);
  if (size === 0) return gap.map(() => 0);
  const basis = rangeBasis(rows, width);
  const rest = [...gap];
  for (const already of basis) {
    const along = already.reduce((total, value, index) => total + value * rest[index], 0);
    for (let index = 0; index < rest.length; index++) rest[index] -= along * already[index];
  }
  return rest;
}

/**
 * An orthonormal basis for the span of the rows' first `width` columns.
 *
 * Kept per rows array: one mobility answer projects dozens of gaps against
 * the same Jacobian -- every direction, every pair of them, every angle of
 * the scan between -- and rebuilding the basis for each was most of the cost
 * of counting the horse's freedoms on every pointer move. Nothing here writes
 * to a Jacobian once it is built, so the basis cannot go stale.
 */
function rangeBasis(rows: number[][], width: number): number[][] {
  let byWidth = rangeBases.get(rows);
  if (!byWidth) {
    byWidth = new Map();
    rangeBases.set(rows, byWidth);
  }
  const kept = byWidth.get(width);
  if (kept) return kept;
  const basis: number[][] = [];
  for (let col = 0; col < width; col++) {
    const direction = rows.map((row) => row[col]);
    // Reorthogonalize: at a tangency, angular columns can be hundreds of
    // times larger than translation columns. One pass left a false range
    // direction that swallowed the unclosable second-order gap.
    for (let pass = 0; pass < 2; pass++) {
      for (const already of basis) {
        const along = already.reduce((total, value, index) => total + value * direction[index], 0);
        for (let index = 0; index < direction.length; index++) {
          direction[index] -= along * already[index];
        }
      }
    }
    const length = Math.hypot(...direction);
    // What is left of a column after the others is either a new direction or
    // rounding dust; the threshold is against the column it came from.
    const raw = Math.hypot(...rows.map((row) => row[col]));
    if (length <= raw * 1e-9) continue;
    basis.push(direction.map((value) => value / length));
  }
  byWidth.set(width, basis);
  return basis;
}

const rangeBases = new WeakMap<number[][], Map<number, number[][]>>();

/**
 * The freedoms these rows leave: a basis for everything they do not forbid.
 *
 * Gaussian elimination with a pivot chosen for size, then one vector per column
 * no pivot landed in. The tolerance is relative to the largest entry seen, so
 * it means the same thing on a drawing measured in meters and one measured in
 * model units.
 */
function nullSpace(rows: number[][], width: number): number[][] {
  const matrix = rows.map((row) => [...row]);
  let largest = 0;
  for (const row of matrix) for (const value of row) largest = Math.max(largest, Math.abs(value));
  if (largest === 0) return identity(width);
  const tolerance = largest * 1e-9;

  const pivotColumn: number[] = [];
  let rank = 0;
  for (let col = 0; col < width && rank < matrix.length; col++) {
    let best = rank;
    for (let candidate = rank + 1; candidate < matrix.length; candidate++) {
      if (Math.abs(matrix[candidate][col]) > Math.abs(matrix[best][col])) best = candidate;
    }
    if (Math.abs(matrix[best][col]) <= tolerance) continue;
    [matrix[rank], matrix[best]] = [matrix[best], matrix[rank]];
    const head = matrix[rank];
    const lead = head[col];
    for (let k = 0; k < width; k++) head[k] /= lead;
    for (let other = 0; other < matrix.length; other++) {
      if (other === rank) continue;
      const factor = matrix[other][col];
      if (factor === 0) continue;
      for (let k = 0; k < width; k++) matrix[other][k] -= factor * head[k];
    }
    pivotColumn.push(col);
    rank++;
  }

  const pinned = new Set(pivotColumn);
  const basis: number[][] = [];
  for (let col = 0; col < width; col++) {
    if (pinned.has(col)) continue;
    const vector = new Array<number>(width).fill(0);
    vector[col] = 1;
    pivotColumn.forEach((pinnedCol, row) => {
      vector[pinnedCol] = -matrix[row][col];
    });
    basis.push(vector);
  }
  return basis;
}

function identity(width: number): number[][] {
  return Array.from({ length: width }, (_, index) => {
    const vector = new Array<number>(width).fill(0);
    vector[index] = 1;
    return vector;
  });
}
