import './joint';
import { ram, rewire, weldBracketOnto } from '../../test-utils/cylinder-graph';
import { Coord } from './coord';
import {
  Cylinder,
  CylinderLengths,
  HEAD_CLEARANCE_R,
  MIN_STROKE_R,
  cylinderBarrelFloor,
  cylinderHeadHalf,
  cylinderJoints,
  cylinderLock,
  cylinderMembers,
  cylinderMinimumSpan,
  cylinderOfJointIn,
  cylinderOfLinkIn,
  cylinderPoseAlong,
  cylinderRodFloor,
  cylinderSpanLayout,
  cylinderSpanLayoutFrom,
  cylinderSpanRange,
  cylinderStroke,
  cylinderStrokeAlong,
  cylindersEnclosing,
  cylindersIn,
  cylindersOfLinkIn,
  isCylinderInner,
  isInsideCylinder,
  layoutCylinder,
  memberInertiaIsDerived,
} from './cylinder';
import { cylinderGestureEnds } from './cylinder-gesture-ends';
import { RealJoint, RevJoint } from './joint';
import { CYLINDER } from './joint-marks';
import { LinkHold, RealLink } from './link';
import {
  cylinderAngleCarrier,
  cylinderHoldsAngle,
  heldBars,
  heldBarsAt,
  holdOf,
  memberHoldReads,
  memberHoldTransition,
} from './link-holds';

describe('cylinder-gesture-ends', () => {
  describe('cylinderGestureEnds', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 2, 0);
    const ab = new RealLink('AB', [a, b]);

    it('puts the base where the gesture started on empty grid', () => {
      const start = { at: new Coord(0, 5) };
      const end = { at: new Coord(3, 5), joint: b };
      expect(cylinderGestureEnds(start, end, 1)).toEqual({
        base: start,
        rodEnd: end,
        rodHeld: false,
      });
    });

    for (const [on, start] of [
      ['joint', { at: new Coord(0, 0), joint: a }],
      ['link', { at: new Coord(1, 0), link: ab }],
    ] as const) {
      it(`puts the base where the gesture ended when it started on a ${on}`, () => {
        const end = { at: new Coord(3, 5) };
        expect(cylinderGestureEnds(start, end, 1)).toEqual({
          base: end,
          rodEnd: start,
          rodHeld: true,
        });
      });
    }

    it('drops an end on the joint the gesture started from', () => {
      const start = { at: new Coord(0, 0), joint: a };
      const ends = cylinderGestureEnds(start, { at: new Coord(0, 0), joint: a }, 1);
      expect(ends.base.joint).toBeUndefined();
    });
  });
});

describe('cylinder-layout', () => {
  // The parametric drag: pose first, then size. Inside the ram's own travel only
  // the piston moves and the ram keeps the size it was given; push past a stop and
  // the ram resizes with barrel and rod staying equal. Collinearity holds by
  // construction, the anchor mount never moves.
  //
  // This replaces the flexbox rule, where the barrel absorbed a span change first
  // up to a ceiling and the rod then grew without bound. Nothing about that
  // survives — under barrel = rod there is no split left to negotiate — so those
  // tests are gone rather than adapted.
  //
  // Every case here hands the layout two *equal* members, which is what every
  // drawing made before decision S3 has, and every number is the number it was
  // before the two lengths could differ. `cylinder-members.spec.ts` is where they
  // differ.

  const R = 0.15;
  // barrel = stroke + CLEARANCE, span = stroke(1 + start) + LOCK, and
  // LOCK = 2 * CLEARANCE + the head's half-length.
  const BORE = HEAD_CLEARANCE_R * R;
  /** The lock at any stroke long enough for a full-size head, which all of these are. */
  const LOCK = cylinderLock(40, R);
  const HEAD_HALF = CYLINDER.headAlongHalfMax * R;
  const MIN_STROKE = MIN_STROKE_R * R;
  /** The floor ram's span. Its head has shrunk to fit, so it carries its own lock. */
  const SPAN_MIN = cylinderMinimumSpan(R);

  const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.hypot(q.x - p.x, q.y - p.y);

  const cross = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    p: { x: number; y: number }
  ) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

  /** The two members a cylinder of this stroke is drawn with: equal, as one is. */
  const equal = (stroke: number) => ({ barrel: stroke + BORE, rod: stroke + BORE });

  /** A cylinder of this stroke, laid along +x from the origin, dragged to `span`. */
  const drag = (stroke: number, span: number) =>
    layoutCylinder({ x: 0, y: 0 }, { x: span, y: 0 }, equal(stroke), R, 'barrel')!;

  describe('the cylinder is one size number and one position number', () => {
    it('makes barrel and rod equal at every size', () => {
      for (const stroke of [MIN_STROKE, 1, 3, 40]) {
        const members = cylinderMembers(stroke, 0.5, R);
        expect(members.barrel).toBeCloseTo(members.rod, 12);
        expect(members.barrel).toBeCloseTo(stroke + BORE, 12);
      }
    });

    it('spends exactly the clearance, and nothing else, out of the barrel', () => {
      // The head runs from a clearance off the mount to the mouth, so the barrel
      // is the stroke plus that one gap -- the only reason the stroke is not the
      // whole barrel.
      expect(cylinderStroke(5 + BORE, R)).toBeCloseTo(5, 12);
      expect(cylinderStroke(BORE, R)).toBe(0);
      expect(cylinderStroke(BORE / 2, R)).toBe(0);
    });

    it('reads retracted and extended off the stroke alone', () => {
      const { retracted, extended } = cylinderSpanRange(equal(4), R);
      expect(retracted).toBeCloseTo(4 + LOCK, 12);
      expect(extended).toBeCloseTo(8 + LOCK, 12);
      // Extension approaches 2x for a long ram and is much less for a short one:
      // the ceiling the equality buys, and the reason more reach means a link.
      expect(extended / retracted).toBeLessThan(2);
    });

    it('lands the span exactly where the size and position say', () => {
      for (const start of [0, 0.25, 1]) {
        const members = cylinderMembers(6, start, R);
        expect(members.span).toBeCloseTo(6 * (1 + start) + LOCK, 12);
      }
    });
  });

  describe('the stroke interval', () => {
    it('runs the head from a clearance off the mount to clean outside the mouth', () => {
      // Both bounds are the pin, so both carry the head's half-length: the low
      // one is the clearance plus it, and the high one runs *past* the barrel by
      // it, because fully open the head has left the barrel entirely.
      const { min, max, usable } = cylinderStrokeAlong(9 + BORE, R);
      expect(usable).toBe(true);
      expect(min - HEAD_HALF).toBeCloseTo(BORE, 12);
      expect(max - HEAD_HALF).toBeCloseTo(9 + BORE, 12);
      expect(max - min).toBeCloseTo(9, 12);
    });

    it('collapses to one point rather than inverting when the barrel is under its clearance', () => {
      // Object Scale can walk a legal barrel under the clearance at any moment,
      // and every caller clamps or samples against this interval -- handed
      // max < min they would each silently do something different.
      const under = cylinderStrokeAlong(BORE / 2, R);
      expect(under.usable).toBe(false);
      expect(under.min).toBe(under.max);
      expect(under.min).toBeCloseTo(BORE / 4 + cylinderHeadHalf(BORE / 2, R), 12);
    });

    it('calls a barrel with less than the floor stroke unusable too', () => {
      expect(cylinderStrokeAlong(BORE + MIN_STROKE / 2, R).usable).toBe(false);
      expect(cylinderStrokeAlong(BORE + MIN_STROKE * 1.01, R).usable).toBe(true);
    });
  });

  describe('dragging a mount: pose first, then size', () => {
    it('moves only the piston while the span is inside the travel', () => {
      const stroke = 5;
      const { retracted, extended } = cylinderSpanRange(equal(stroke), R);
      for (const span of [retracted, (retracted + extended) / 2, extended]) {
        const pose = drag(stroke, span);
        // The size the ram was given, untouched.
        expect(dist(pose.mountA, pose.inner)).toBeCloseTo(stroke + BORE, 9);
        // And the mount exactly where the cursor put it.
        expect(pose.mountB.x).toBeCloseTo(span, 9);
      }
    });

    it('grows the ram past fully extended, at half the speed of the mount', () => {
      const stroke = 5;
      const { extended } = cylinderSpanRange(equal(stroke), R);
      const pulled = 3;
      const pose = drag(stroke, extended + pulled);

      // Both halves grow, so the mount travels twice as far as the stroke does.
      expect(cylinderStroke(dist(pose.mountA, pose.inner), R)).toBeCloseTo(stroke + pulled / 2, 9);
      expect(pose.mountB.x).toBeCloseTo(extended + pulled, 9);
    });

    it('shrinks the ram past fully retracted, one for one with the mount', () => {
      const stroke = 5;
      const { retracted } = cylinderSpanRange(equal(stroke), R);
      const pushed = 2;
      const pose = drag(stroke, retracted - pushed);

      expect(cylinderStroke(dist(pose.mountA, pose.inner), R)).toBeCloseTo(stroke - pushed, 9);
      expect(pose.mountB.x).toBeCloseTo(retracted - pushed, 9);
    });

    it('stops at the floor rather than making a degenerate part', () => {
      const pose = drag(5, 0.001);

      expect(cylinderStroke(dist(pose.mountA, pose.inner), R)).toBeCloseTo(MIN_STROKE, 9);
      expect(dist(pose.mountA, pose.mountB)).toBeCloseTo(SPAN_MIN, 9);
    });

    it('is non-destructive for any drag that stays inside the travel', () => {
      // The whole argument for pose-before-size: a ram you sized cannot be
      // resized by accident, only by deliberately pushing past its own stop.
      const stroke = 7;
      const { retracted, extended } = cylinderSpanRange(equal(stroke), R);
      for (let i = 0; i <= 20; i++) {
        const span = retracted + ((extended - retracted) * i) / 20;
        expect(
          cylinderStroke(cylinderSpanLayout(span, equal(stroke), R).lengths.barrel, R)
        ).toBeCloseTo(stroke, 9);
      }
    });

    it('round-trips: the span it reports is the span it was asked for', () => {
      for (const span of [SPAN_MIN, 4, 9, 30]) {
        expect(cylinderSpanLayout(span, equal(5), R).span).toBeCloseTo(Math.max(span, SPAN_MIN), 9);
      }
    });
  });

  describe('layoutCylinder, in the plane', () => {
    it('puts every joint exactly on the mount-to-mount axis', () => {
      const pose = layoutCylinder({ x: 1, y: 2 }, { x: 5.3, y: 6.1 }, equal(3), R, 'barrel')!;

      for (const point of [pose.inner, pose.seal]) {
        expect(Math.abs(cross(pose.mountA, pose.mountB, point))).toBeLessThan(1e-9);
      }
    });

    it('holds the anchor mount exactly still', () => {
      const barrelMount = { x: 1.25, y: -0.75 };
      const rodMount = { x: 7, y: 3 };

      expect(layoutCylinder(barrelMount, rodMount, equal(2), R, 'barrel')!.mountA).toEqual(
        barrelMount
      );
      expect(layoutCylinder(barrelMount, rodMount, equal(2), R, 'rod')!.mountB).toEqual(rodMount);
    });

    it('rotates rigidly about the anchor as the dragged mount swings', () => {
      const anchor = { x: 2, y: 1 };
      const flat = layoutCylinder(anchor, { x: 8, y: 1 }, equal(3), R, 'barrel')!;
      const swung = layoutCylinder(anchor, { x: 2, y: 7 }, equal(3), R, 'barrel')!;

      expect(dist(swung.mountA, swung.mountB)).toBeCloseTo(dist(flat.mountA, flat.mountB), 9);
      expect(dist(swung.inner, swung.seal)).toBeCloseTo(dist(flat.inner, flat.seal), 9);
      expect(swung.mountA).toEqual(anchor);
    });

    it('holds the axis instead of flipping when a drag crosses the anchor', () => {
      const pose = layoutCylinder({ x: 0, y: 0 }, { x: -5, y: 0 }, equal(3), R, 'barrel', {
        x: 1,
        y: 0,
      })!;

      expect(pose.mountB.x).toBeCloseTo(SPAN_MIN, 9);
      expect(pose.mountB.x).toBeGreaterThan(0);
    });

    it('declines coincident mounts with no axis hint', () => {
      expect(layoutCylinder({ x: 1, y: 1 }, { x: 1, y: 1 }, equal(3), R, 'barrel')).toBeUndefined();
    });
  });
});

describe('cylinder-members', () => {
  /**
   * Two members with their own lengths (decision S3), and who gives when a mount
   * is dragged past a stop (decision S4).
   *
   * The first `describe` is the one that matters most: for two *equal* members
   * every function here answers exactly what it answered when they had to be
   * equal. It is checked against `cylinderSpanLayoutFrom`, which is the old
   * implementation untouched — creation still uses it, so it is a live oracle
   * rather than a copy of the numbers that would drift with them.
   */

  const R = 0.15;
  const CLEARANCE = HEAD_CLEARANCE_R * R;

  /** The two members a cylinder of this stroke is drawn with, as creation draws them. */
  const equal = (stroke: number): CylinderLengths => ({
    barrel: stroke + CLEARANCE,
    rod: stroke + CLEARANCE,
  });

  describe('equal members answer exactly what one number answered', () => {
    it('reads the same two ends of the span', () => {
      for (const stroke of [0.5, 4, 40]) {
        const members = equal(stroke);
        const { retracted, extended } = cylinderSpanRange(members, R);
        const asOne = cylinderSpanLayoutFrom(retracted, 0, R);
        expect(asOne.span).toBeCloseTo(retracted, 9);
        expect(asOne.stroke).toBeCloseTo(stroke, 9);
        expect(cylinderSpanLayoutFrom(extended, 1, R).span).toBeCloseTo(extended, 9);
      }
    });

    it('holds the size for any span inside the travel', () => {
      const members = equal(7);
      const { retracted, extended } = cylinderSpanRange(members, R);
      for (let i = 0; i <= 20; i++) {
        const span = retracted + ((extended - retracted) * i) / 20;
        const fit = cylinderSpanLayout(span, members, R);
        expect(fit.lengths).toEqual(members);
        expect(fit.span).toBeCloseTo(span, 9);
        expect(fit.start).toBeCloseTo(i / 20, 9);
        expect(fit.atMinimum).toBe(false);
      }
    });

    it('resizes past a stop exactly as the one-number layout does', () => {
      const members = equal(5);
      const { retracted, extended } = cylinderSpanRange(members, R);
      for (const [span, start] of [
        [extended + 3, 1],
        [extended + 0.2, 1],
        [retracted - 2, 0],
        [retracted - 0.1, 0],
        // Below the floor, where both stop.
        [0.001, 0],
      ] as const) {
        const fit = cylinderSpanLayout(span, members, R);
        const asOne = cylinderSpanLayoutFrom(span, start, R);
        expect(fit.lengths.barrel).toBeCloseTo(asOne.barrel, 9);
        expect(fit.lengths.rod).toBeCloseTo(asOne.rod, 9);
        expect(fit.along).toBeCloseTo(asOne.sealAlong, 9);
        expect(fit.span).toBeCloseTo(asOne.span, 9);
      }
    });

    it('stops at the shortest cylinder there is, and says so', () => {
      const fit = cylinderSpanLayout(0.001, equal(5), R);
      expect(fit.span).toBeCloseTo(cylinderMinimumSpan(R), 9);
      expect(cylinderStroke(fit.lengths.barrel, R)).toBeCloseTo(
        cylinderBarrelFloor(R) - CLEARANCE,
        9
      );
      expect(fit.lengths.rod).toBeCloseTo(fit.lengths.barrel, 9);
      expect(fit.atMinimum).toBe(true);
    });
  });

  describe('the travel is the barrel’s and the rod only reaches', () => {
    it('shifts both ends of the span by a longer rod, leaving the stroke alone', () => {
      const short = cylinderSpanRange({ barrel: 6, rod: 6 }, R);
      const long = cylinderSpanRange({ barrel: 6, rod: 9 }, R);
      expect(long.retracted - short.retracted).toBeCloseTo(3, 12);
      expect(long.extended - short.extended).toBeCloseTo(3, 12);
      expect(long.extended - long.retracted).toBeCloseTo(short.extended - short.retracted, 12);
    });

    it('floors the rod at the barrel’s own travel, which equal members always clear', () => {
      expect(cylinderRodFloor(6, R)).toBeCloseTo(cylinderStroke(6, R), 12);
      const members = equal(4);
      expect(members.rod).toBeGreaterThan(cylinderRodFloor(members.barrel, R));
    });

    it('reads the start off the seal, so a longer rod does not move the cylinder', () => {
      const along = cylinderStrokeAlong(6, R).min + 2;
      const fit = cylinderSpanLayout(along + 9, { barrel: 6, rod: 9 }, R);
      expect(fit.along).toBeCloseTo(along, 9);
      expect(fit.start).toBeCloseTo(2 / cylinderStroke(6, R), 9);
    });
  });

  describe('a mount dragged past open', () => {
    const members = { barrel: 6, rod: 9 };
    const { extended } = cylinderSpanRange(members, R);

    it('grows both by the same amount when neither is fixed', () => {
      const fit = cylinderSpanLayout(extended + 4, members, R);
      expect(fit.span).toBeCloseTo(extended + 4, 6);
      expect(fit.start).toBeCloseTo(1, 9);
      expect(fit.lengths.barrel - members.barrel).toBeCloseTo(fit.lengths.rod - members.rod, 6);
      expect(fit.atMinimum).toBe(false);
    });

    it('lets the rod take all of it when the barrel is fixed', () => {
      const fit = cylinderSpanLayout(extended + 4, members, R, { barrel: true });
      expect(fit.lengths.barrel).toBeCloseTo(members.barrel, 12);
      expect(fit.lengths.rod).toBeCloseTo(members.rod + 4, 9);
      expect(fit.span).toBeCloseTo(extended + 4, 9);
    });

    it('lets the barrel take all of it when the rod is fixed', () => {
      const fit = cylinderSpanLayout(extended + 1, members, R, { rod: true });
      expect(fit.lengths.rod).toBeCloseTo(members.rod, 12);
      expect(fit.lengths.barrel).toBeGreaterThan(members.barrel);
      expect(fit.span).toBeCloseTo(extended + 1, 6);
    });

    it('stops the barrel where its travel would outgrow the fixed rod', () => {
      // Past this the far joint would be pulled inside the mouth on the way
      // closed, which is a cylinder that cannot close rather than a longer one.
      const ceiling = members.rod + CLEARANCE;
      const reach = cylinderSpanRange({ barrel: ceiling, rod: members.rod }, R).extended;
      const fit = cylinderSpanLayout(reach + 5, members, R, { rod: true });
      expect(fit.lengths.barrel).toBeCloseTo(ceiling, 6);
      expect(cylinderStroke(fit.lengths.barrel, R)).toBeCloseTo(members.rod, 6);
      expect(fit.span).toBeCloseTo(reach, 6);
      expect(fit.atMinimum).toBe(true);
    });

    it('stops the mount at the stop when both are fixed', () => {
      const fit = cylinderSpanLayout(extended + 4, members, R, { barrel: true, rod: true });
      expect(fit.lengths).toEqual(members);
      expect(fit.span).toBeCloseTo(extended, 9);
      expect(fit.start).toBeCloseTo(1, 9);
      expect(fit.atMinimum).toBe(true);
    });
  });

  describe('a mount pushed past closed', () => {
    const members = { barrel: 6, rod: 9 };
    const { retracted } = cylinderSpanRange(members, R);

    it('shrinks both by the same amount when neither is fixed', () => {
      const fit = cylinderSpanLayout(retracted - 2, members, R);
      expect(fit.span).toBeCloseTo(retracted - 2, 6);
      expect(fit.start).toBeCloseTo(0, 9);
      expect(members.barrel - fit.lengths.barrel).toBeCloseTo(members.rod - fit.lengths.rod, 6);
      expect(fit.atMinimum).toBe(false);
    });

    it('lets the rod give when the barrel is fixed', () => {
      const fit = cylinderSpanLayout(retracted - 2, members, R, { barrel: true });
      expect(fit.lengths.barrel).toBeCloseTo(members.barrel, 12);
      expect(fit.lengths.rod).toBeCloseTo(members.rod - 2, 9);
      expect(fit.span).toBeCloseTo(retracted - 2, 9);
    });

    it('stops the rod at its own floor, which is the travel', () => {
      const floor = cylinderRodFloor(members.barrel, R);
      const shortest = cylinderStrokeAlong(members.barrel, R).min + floor;
      const fit = cylinderSpanLayout(shortest - 3, members, R, { barrel: true });
      expect(fit.lengths.rod).toBeCloseTo(floor, 9);
      expect(fit.span).toBeCloseTo(shortest, 9);
      expect(fit.atMinimum).toBe(true);
    });

    it('stops the mount at the stop when the rod is fixed, barrel fixed or not', () => {
      // Closing further asks the rod to be shorter, which is the one thing it is
      // refusing to be -- so a fixed rod alone is as final as both fixed.
      for (const holds of [{ rod: true }, { barrel: true, rod: true }]) {
        const fit = cylinderSpanLayout(retracted - 2, members, R, holds);
        expect(fit.lengths).toEqual(members);
        expect(fit.span).toBeCloseTo(retracted, 9);
        expect(fit.start).toBeCloseTo(0, 9);
        expect(fit.atMinimum).toBe(true);
      }
    });
  });

  describe('the one pose constructor', () => {
    it('puts N, S and B on the axis at the lengths it was given', () => {
      const axis = { x: Math.cos(0.7), y: Math.sin(0.7) };
      const pose = cylinderPoseAlong({ x: 2, y: -1 }, axis, { barrel: 6, rod: 9 }, 4);
      const from = (point: { x: number; y: number }) =>
        Math.hypot(point.x - pose.mountA.x, point.y - pose.mountA.y);

      expect(pose.mountA).toEqual({ x: 2, y: -1 });
      expect(from(pose.inner)).toBeCloseTo(6, 12);
      expect(from(pose.seal)).toBeCloseTo(4, 12);
      expect(from(pose.mountB)).toBeCloseTo(13, 12);
      for (const point of [pose.inner, pose.seal, pose.mountB]) {
        const across = (point.x - pose.mountA.x) * axis.y - (point.y - pose.mountA.y) * axis.x;
        expect(Math.abs(across)).toBeLessThan(1e-12);
      }
    });
  });
});

describe('cylinder-member-holds', () => {
  /**
   * One angle, two padlocks (decision S5).
   *
   * A member holds one thing, like any bar, and the URL's `H` entry is still one
   * per link — so the cylinder's angle is written on *a* member and read from
   * *either*, and a member's own fixed length is a separate row that the hold
   * solver never sees. That makes one member's two rows able to read held at
   * once, which is the thing `holdOf` cannot express and the thing every case
   * below is about.
   *
   * The table is exhaustive on purpose. Each row is a press the panel can make,
   * and the pair of flags it lands on is what a shared URL will carry.
   */

  function parts(): { cylinder: Cylinder; barrel: RealLink; rod: RealLink; links: RealLink[] } {
    const built = ram();
    const cylinder = cylindersIn(built.joints)[0];
    return {
      cylinder,
      barrel: cylinder.barrel as RealLink,
      rod: cylinder.rod,
      links: built.links as RealLink[],
    };
  }

  /** Put the two flags where a case starts, then press one row. */
  function press(
    from: { barrel: LinkHold; rod: LinkHold },
    on: 'barrel' | 'rod',
    which: 'length' | 'angle',
    set: boolean
  ) {
    const { cylinder, barrel, rod } = parts();
    barrel.hold = from.barrel;
    rod.hold = from.rod;
    const next = memberHoldTransition(cylinder, on === 'barrel' ? barrel : rod, which, set);
    return next ?? { barrel: barrel.hold, rod: rod.hold };
  }

  describe('either member holds the cylinder’s angle', () => {
    it('reads the angle as held whichever member carries the flag', () => {
      for (const carrier of ['barrel', 'rod'] as const) {
        const { cylinder, barrel, rod } = parts();
        (carrier === 'barrel' ? barrel : rod).hold = 'angle';

        expect(cylinderHoldsAngle(cylinder)).toBe(true);
        expect(cylinderAngleCarrier(cylinder)!.id).toBe((carrier === 'barrel' ? barrel : rod).id);
        for (const member of [barrel, rod]) {
          expect(memberHoldReads(cylinder, member, 'angle')).toBe(true);
        }
      }
    });

    it('emits one bar on the two joints, whichever member carries it', () => {
      for (const carrier of ['barrel', 'rod'] as const) {
        const { cylinder, barrel, rod, links } = parts();
        (carrier === 'barrel' ? barrel : rod).hold = 'angle';

        const bars = heldBars(links, [cylinder]);
        expect(bars).toHaveLength(1);
        expect([bars[0].a, bars[0].b]).toEqual([cylinder.mountA.id, cylinder.mountB.id]);
        expect(bars[0].hold).toBe('angle');
        expect(heldBarsAt(cylinder.mountA, links, [cylinder]).map((bar) => bar.id)).toEqual([
          bars[0].id,
        ]);
      }
    });

    it('never hands a member’s fixed length to the solver', () => {
      const { cylinder, barrel, rod, links } = parts();
      barrel.hold = 'length';
      rod.hold = 'length';

      expect(heldBars(links, [cylinder])).toEqual([]);
      expect(holdOf(barrel, cylinder.seal.links[0].joints, [cylinder])).toBeUndefined();
      // The row still reads held on the member that set it, and only there.
      expect(memberHoldReads(cylinder, barrel, 'length')).toBe(true);
      expect(memberHoldReads(cylinder, barrel, 'angle')).toBe(false);
    });

    it('lets a member keep its length while the part keeps its angle', () => {
      const { cylinder, barrel, rod } = parts();
      barrel.hold = 'angle';
      rod.hold = 'length';

      expect(memberHoldReads(cylinder, rod, 'angle')).toBe(true);
      expect(memberHoldReads(cylinder, rod, 'length')).toBe(true);
      expect(memberHoldReads(cylinder, barrel, 'length')).toBe(false);
    });
  });

  describe('the transition table', () => {
    const NONE = { barrel: undefined, rod: undefined } as const;

    it('fixes the angle on the barrel first, which is where every old drawing has it', () => {
      expect(press(NONE, 'barrel', 'angle', true)).toEqual({ barrel: 'angle', rod: undefined });
      expect(press(NONE, 'rod', 'angle', true)).toEqual({ barrel: 'angle', rod: undefined });
    });

    it('puts it on the free member when the barrel is keeping its length', () => {
      expect(press({ barrel: 'length', rod: undefined }, 'barrel', 'angle', true)).toEqual({
        barrel: 'length',
        rod: 'angle',
      });
    });

    it('replaces the pressed member’s length when both are keeping one', () => {
      const both = { barrel: 'length', rod: 'length' } as const;
      expect(press(both, 'barrel', 'angle', true)).toEqual({ barrel: 'angle', rod: 'length' });
      expect(press(both, 'rod', 'angle', true)).toEqual({ barrel: 'length', rod: 'angle' });
    });

    it('does nothing when the angle is already held', () => {
      const { cylinder, barrel, rod } = parts();
      barrel.hold = 'angle';
      expect(memberHoldTransition(cylinder, rod, 'angle', true)).toBeUndefined();
      expect(memberHoldTransition(cylinder, barrel, 'angle', true)).toBeUndefined();
    });

    it('releases the angle from both, pressed from either row', () => {
      for (const from of [
        { barrel: 'angle', rod: undefined },
        { barrel: undefined, rod: 'angle' },
        { barrel: 'angle', rod: 'length' },
      ] as const) {
        for (const on of ['barrel', 'rod'] as const) {
          const next = press(from, on, 'angle', false);
          expect(next.barrel).not.toBe('angle');
          expect(next.rod).not.toBe('angle');
        }
      }
    });

    it('hands the angle to the other member rather than dropping it', () => {
      expect(press({ barrel: 'angle', rod: undefined }, 'barrel', 'length', true)).toEqual({
        barrel: 'length',
        rod: 'angle',
      });
      expect(press({ barrel: undefined, rod: 'angle' }, 'rod', 'length', true)).toEqual({
        barrel: 'angle',
        rod: 'length',
      });
    });

    it('replaces the angle when the other member has no room for it', () => {
      expect(press({ barrel: 'angle', rod: 'length' }, 'barrel', 'length', true)).toEqual({
        barrel: 'length',
        rod: 'length',
      });
    });

    it('fixes and releases a member’s own length without touching the other', () => {
      expect(press(NONE, 'rod', 'length', true)).toEqual({ barrel: undefined, rod: 'length' });
      expect(press({ barrel: 'angle', rod: 'length' }, 'rod', 'length', false)).toEqual({
        barrel: 'angle',
        rod: undefined,
      });
    });

    it('reports no change rather than an identical pair', () => {
      const { cylinder, barrel, rod } = parts();
      rod.hold = 'length';
      expect(memberHoldTransition(cylinder, rod, 'length', true)).toBeUndefined();
      expect(memberHoldTransition(cylinder, barrel, 'length', false)).toBeUndefined();
    });

    it('answers nothing for a link that is not one of the two members', () => {
      const { cylinder } = parts();
      const stranger = new RealLink('XY', [cylinder.mountA, cylinder.mountB]);
      expect(memberHoldTransition(cylinder, stranger, 'angle', true)).toBeUndefined();
    });
  });
});

describe('cylinder-ownership', () => {
  /**
   * Who owns a cylinder's bars, once a mount can be welded into something else.
   *
   * A ram is four joints and two links recognized structurally on demand, and
   * the recognition used to answer one question: which two-joint bar is the
   * barrel, which is the rod. That is the right answer for the *skin*, which
   * draws those bars, and the wrong one for an *edit*, which has to move whatever
   * rigid body they belong to. While a mount could not be welded the two were the
   * same link and nothing had to choose. They stop being the same the moment a
   * bracket is welded on, and a pose that moved the bar and not the bracket would
   * leave the bracket standing where the ram used to be.
   *
   * So the descriptor carries both now, and these are the claims that make the
   * pair trustworthy: the leaf is found however deeply it is nested, the root is
   * the body an edit must carry, ambiguity is refused rather than guessed at, and
   * neither answer depends on the order anything was drawn in.
   *
   * Built by hand rather than through the service on purpose. The public weld
   * refused a mount when this was written -- that ban was lifted in step 5 of
   * `docs/cylinder-mount-joints-plan.md` -- and a resolver is a pure function of
   * the graph, so the graph is what it should be tested against.
   */

  describe('which body owns a cylinder’s bars', () => {
    it('reads a plain ram as its own root on both sides', () => {
      const [cylinder] = cylindersIn(ram().joints);

      expect(cylinder.barrel.id).toBe('AB');
      expect(cylinder.rod.id).toBe('CD');
      // Nothing has swallowed either bar, so each is its own body.
      expect(cylinder.barrelRoot.id).toBe('AB');
      expect(cylinder.rodRoot.id).toBe('CD');
    });

    for (const side of ['barrel', 'rod'] as const) {
      it(`keeps the ${side} bar as the skin while the compound becomes the body`, () => {
        const parts = ram();
        const { compound } =
          side === 'barrel'
            ? weldBracketOnto(parts, parts.mountA, parts.barrel, 'AX', { x: -3, y: 4 })
            : weldBracketOnto(parts, parts.mountB, parts.rod, 'DY', { x: 13, y: 4 });
        const [cylinder] = cylindersIn(parts.joints);

        // The silhouette is still the bar between the two slot joints, and the
        // thing a drag has to carry is the whole compound.
        expect(cylinder.barrel.id).toBe('AB');
        expect(cylinder.rod.id).toBe('CD');
        expect(cylinder.barrelRoot.id).toBe(side === 'barrel' ? compound.id : 'AB');
        expect(cylinder.rodRoot.id).toBe(side === 'rod' ? compound.id : 'CD');
        expect(cylinder.mountA.id).toBe('A');
        expect(cylinder.mountB.id).toBe('D');
      });
    }

    it('finds a bar nested more than one subset deep', () => {
      // A bracket welded on, and then the whole thing welded into something
      // larger. Searching one level down would lose the barrel at exactly the
      // point the drawing got complicated.
      const parts = ram();
      const { compound, far } = weldBracketOnto(parts, parts.mountA, parts.barrel, 'AX', {
        x: -3,
        y: 4,
      });
      const outerFar = new RevJoint('Z', -6, 8);
      const outerBar = new RealLink('XZ', [far, outerFar]);
      const outer = new RealLink(
        'ABXZ',
        [...compound.joints, outerFar],
        undefined,
        undefined,
        undefined,
        [compound, outerBar]
      );
      far.isWelded = true;
      parts.joints.push(outerFar);
      parts.links = parts.links.filter((link) => link.id !== compound.id);
      parts.links.push(outer);
      rewire(parts.joints, parts.links);

      const [cylinder] = cylindersIn(parts.joints);

      expect(cylinder).toBeDefined();
      expect(cylinder.barrel.id).toBe('AB');
      expect(cylinder.barrelRoot.id).toBe('ABXZ');
    });

    it('refuses a compound holding two candidate rods rather than picking one', () => {
      // Two bars on the pin, both two-joint, both inside one body: which is the
      // rod is not a question the drawing answers, and guessing would make the
      // skin depend on the order the reader drew them.
      const parts = ram();
      const decoy = new RealLink('CE', [parts.seal, new RevJoint('E', 6, 5)]);
      const compound = new RealLink(
        'CDE',
        [...parts.rod.joints, decoy.joints[1]],
        undefined,
        undefined,
        undefined,
        [parts.rod, decoy]
      );
      // Only the compound. The slider's other link used to be its own block.
      parts.seal.links = [compound];

      const joints = parts.joints;
      expect(cylindersIn(joints)).toHaveLength(0);
    });

    it('gives the same answer whichever order the joints arrive in', () => {
      const parts = ram();
      weldBracketOnto(parts, parts.mountA, parts.barrel, 'AX', { x: -3, y: 4 });
      const joints = parts.joints;

      const forward = cylindersIn(joints)[0];
      const backward = cylindersIn([...joints].reverse())[0];

      expect(backward.barrel.id).toBe(forward.barrel.id);
      expect(backward.barrelRoot.id).toBe(forward.barrelRoot.id);
      expect(backward.mountA.id).toBe(forward.mountA.id);
      expect(backward.mountB.id).toBe(forward.mountB.id);
    });
  });

  describe('the roles a joint plays on a cylinder', () => {
    const parts = ram();
    const joints = parts.joints;
    const cylinders = cylindersIn(joints);
    const cylinder: Cylinder = cylinders[0];

    it('names exactly the four joints it is made of', () => {
      expect(cylinderJoints(cylinder).map((one) => one.id)).toEqual(['A', 'B', 'C', 'D']);
    });

    it('keeps inside and outside apart, since they answer opposite questions', () => {
      // An end joint is where the cylinder attaches to the drawing: an ordinary
      // joint to weld, ground or slide, and outside by this question.
      for (const end of [parts.mountA, parts.mountB]) {
        expect(cylindersEnclosing(cylinders, end)).toHaveLength(0);
        expect(isInsideCylinder(cylinder, end)).toBe(false);
      }

      // Two joints inside, where there were three: the slider and the pin the
      // rod hangs on are one joint (Stage 1 of
      // `docs/joint-type-and-cylinder-plan.md`).
      for (const inside of [parts.inner, parts.seal]) {
        expect(isInsideCylinder(cylinder, inside)).toBe(true);
        expect(cylindersEnclosing(cylinders, inside)).toHaveLength(1);
      }
    });

    it('hides N alone, which is the other half of what “interior” used to mean', () => {
      // Decision S11: *hidden* is N, *inside* is N and S. The seal is the square
      // a reader selects, so it is inside without being hidden.
      expect(isCylinderInner(cylinder, parts.inner)).toBe(true);
      expect(isCylinderInner(cylinder, parts.seal)).toBe(false);
    });

    it('answers membership for every joint, which is the third and different question', () => {
      for (const member of joints) {
        expect(cylinderOfJointIn(cylinders, member)).toBeDefined();
      }
      expect(cylinderOfJointIn(cylinders, new RevJoint('Q', 99, 99))).toBeUndefined();
    });
  });

  describe('which cylinders a link owns', () => {
    it('reports both rams welded into one bracket, not just the first', () => {
      // Deleting this bracket takes two cylinders with it. A first match would
      // take one and leave the other's joints behind.
      const first = ram('1');
      const second = ram('2');
      const shared = new RevJoint('S', -3, 4);
      const compound = new RealLink(
        'shared',
        [first.mountA, second.mountA, shared],
        undefined,
        undefined,
        undefined,
        [first.barrel, second.barrel]
      );
      first.mountA.links = [compound];
      second.mountA.links = [compound];

      const joints = [
        first.mountA,
        first.inner,
        first.mountB,
        first.seal,
        second.mountA,
        second.inner,
        second.mountB,
        second.seal,
      ];
      const cylinders = cylindersIn(joints);
      expect(cylinders).toHaveLength(2);

      const owned = cylindersOfLinkIn(cylinders, compound);
      expect(owned).toHaveLength(2);
      expect(owned.map((one) => one.barrel.id).sort()).toEqual(['A1B1', 'A2B2']);
      // The singular question still has an answer, and it is one of those two.
      expect(cylinderOfLinkIn(cylinders, compound)).toBeDefined();
    });

    it('says nothing about a neighboring bar that merely touches a mount', () => {
      const parts = ram();
      const joints = parts.joints;
      const cylinders = cylindersIn(joints);
      const neighbor = new RealLink('AN', [parts.mountA, new RevJoint('N', -4, 0)]);

      // Pinned to a mount is not membership: the neighbor keeps its own menus
      // and is not swept up by a delete that follows the cylinder.
      expect(cylindersOfLinkIn(cylinders, neighbor)).toHaveLength(0);
    });
  });

  describe('whose inertia is derived from its shape', () => {
    it('says yes to each member bar and no to everything else', () => {
      const parts = ram();
      const cylinders = cylindersIn(parts.joints);

      expect(memberInertiaIsDerived(cylinders, parts.barrel)).toBe(true);
      expect(memberInertiaIsDerived(cylinders, parts.rod)).toBe(true);
      expect(
        memberInertiaIsDerived(
          cylinders,
          new RealLink('AN', [parts.mountA, new RevJoint('N', -4, 0)])
        )
      ).toBe(false);
      expect(memberInertiaIsDerived(cylinders, undefined)).toBe(false);
    });

    it('leaves a compound that merely carries a member its own controls', () => {
      // A bracket welded to a mount is an ordinary rigid body whose shape happens
      // to include a rod. Its mass properties are its own, and the migration in
      // the decoder does not touch it -- so the question here is identity, not
      // the recursive ownership one a delete asks.
      const parts = ram();
      const { compound } = weldBracketOnto(parts, parts.mountA, parts.barrel, 'AX', {
        x: -3,
        y: 4,
      });
      const cylinders = cylindersIn(parts.joints);

      expect(memberInertiaIsDerived(cylinders, compound)).toBe(false);
      expect(memberInertiaIsDerived(cylinders, parts.barrel)).toBe(true);
    });
  });
});
