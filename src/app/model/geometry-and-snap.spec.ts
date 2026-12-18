import './joint';
import { ram, weldBracketOnto } from '../../test-utils/cylinder-graph';
import { createMechanismHarness, wireGraph } from '../../test-utils/mechanism-harness';
import { encodeUrlOf } from '../../test-utils/url-encoding';
import {
  coupledDriveWheelsFixture,
  flywheelSliderCrankFixture,
} from '../../test-utils/verification/feature-fixtures';
import { buildMechanism } from '../../test-utils/verification/fixture';
import { TEMPLATE_LINKAGES } from '../component/MODALS/templates/template-linkages';
import { ActiveObjService } from '../services/active-obj.service';
import { MechanismService } from '../services/mechanism.service';
import { NotificationService } from '../services/notification.service';
import { SettingsService } from '../services/settings.service';
import { MechanismBuilder } from '../services/transcoding/mechanism-builder';
import { StringTranscoder } from '../services/transcoding/string-transcoder';
import { Coord } from './coord';
import { cylindersIn } from './cylinder';
import { graftJoint } from './graft-joint';
import { holdChips } from './hold-chips';
import { HoldBar, HoldJoint, settleHolds } from './hold-solver';
import { PrisJoint, RealJoint, RevJoint } from './joint';
import { distanceNeighbors, distanceRowEnds } from './joint-distances';
import { JOINT_ALPHABET, interiorNames, isLetteredId, nextFreeLetter } from './joint-letters';
import { barHalfWidth } from './joint-marks';
import { linesThrough, snapToLines } from './line-snap';
import { Link, LinkHold, RealLink, heldValues, holdWith, holdsAngle, holdsLength } from './link';
import { compoundAttachmentRefusal, linkAttachStartPoint } from './link-attachment';
import { heldBars, holdJoints } from './link-holds';
import { pickLink } from './link-pick';
import { linkSkeletonPath } from './link-skeleton';
import {
  displayMassUnit,
  inertiaUnitFor,
  massUnitFromFlag,
  readsOtherMetricMass,
  storedInertiaUnit,
  storedMassUnit,
} from './mass-units';
import { placementBearing } from './placement-snap';
import { MODEL_SCALE } from './render-scale';
import { groupRigidBodies, redundantlyHeldJointSets, sharedJointCount } from './rigid-bodies';
import { linkDragGoals, rigidBodyHolds, rigidDragMap } from './rigid-link-drag';
import { SCRUB_SNAP_PX, SCRUB_THUMB_PX, snapsToStart } from './scrub-snap';
import { haloPath } from './selection-halo';
import { uniformBodyOf } from './uniform-body';
import { InertiaUnit, LengthUnit, MassUnit } from './unit-enums';
import { materialOfShape, sharesOf } from './weld-density';
import { weldHoldNotice } from './weld-hold-notice';

describe('placement-snap', () => {
  describe('new link, cylinder, and force bearings', () => {
    it('leaves an unstarted or zero-length gesture alone', () => {
      const point = new Coord(7, -3);
      expect(placementBearing(undefined, point, true)).toBe(point);
      expect(placementBearing(point, point, true)).toBe(point);
    });

    it('snaps only with Option held, in every quadrant without changing length', () => {
      const start = new Coord(7, -3);
      for (let degrees = -179; degrees < 180; degrees += 7) {
        const end = new Coord(
          start.x + 10 * Math.cos((degrees * Math.PI) / 180),
          start.y + 10 * Math.sin((degrees * Math.PI) / 180)
        );
        const snapped = placementBearing(start, end, true);
        const angle = (Math.atan2(snapped.y - start.y, snapped.x - start.x) * 180) / Math.PI;
        expect(angle / 15).toBeCloseTo(Math.round(angle / 15), 8);
        expect(Math.hypot(snapped.x - start.x, snapped.y - start.y)).toBeCloseTo(10, 8);
        expect(placementBearing(start, end, false)).toBe(end);
      }
    });
  });
});

describe('line-snap', () => {
  /** A bar at about 37 degrees: no grid corner lies on it between its ends. */
  const A = { x: 0, y: 0 };
  const B = { x: 4, y: 3 };
  const bar = linesThrough([A, B]);

  /** Signed distance of a point from the bar's line. */
  const offLine = (p: { x: number; y: number }) => (p.x * 3 - p.y * 4) / 5;

  describe('snapToLines', () => {
    it('puts a point nearly on a slanted bar exactly on its line', () => {
      const snapped = snapToLines({ x: 2, y: 1.6 }, bar, [], 0.2)!;
      expect(offLine(snapped.point)).toBeCloseTo(0, 12);
      // The foot of the perpendicular, so the point moves only across the bar.
      expect(snapped.point.x).toBeCloseTo(2.048, 9);
      expect(snapped.point.y).toBeCloseTo(1.536, 9);
    });

    it('leaves a point clear of the line alone', () => {
      expect(snapToLines({ x: 2, y: 2.5 }, bar, [], 0.2)).toBeUndefined();
    });

    it('draws the guide over the whole bar, and past an end the point went beyond', () => {
      const inside = snapToLines({ x: 2, y: 1.55 }, bar, [], 0.2)!;
      expect(inside.guides[0]).toEqual({ x1: 0, y1: 0, x2: 4, y2: 3 });

      const beyond = snapToLines({ x: 8, y: 6.05 }, bar, [], 0.2)!;
      expect(beyond.guides[0].x1).toBeCloseTo(0, 9);
      expect(beyond.guides[0].x2).toBeCloseTo(8.024, 3);
    });

    it('squares up with a neighbor where its axis crosses the line nearby', () => {
      const pivot = { x: 2, y: -5 };
      const snapped = snapToLines({ x: 2.05, y: 1.5 }, bar, [pivot], 0.2)!;
      expect(snapped.point.x).toBeCloseTo(2, 12);
      expect(snapped.point.y).toBeCloseTo(1.5, 12);
      expect(snapped.guides).toHaveLength(2);
      expect(snapped.guides[1]).toEqual({ x1: 2, y1: 1.5, x2: 2, y2: -5 });
    });

    it('picks the nearest of several lines through a plate', () => {
      const lines = linesThrough([A, B, { x: 4, y: 0 }]);
      expect(lines).toHaveLength(3);
      const snapped = snapToLines({ x: 2, y: 0.05 }, lines, [], 0.2)!;
      expect(snapped.point.y).toBeCloseTo(0, 12);
    });

    it('draws no line through two joints in the same place', () => {
      expect(linesThrough([A, { x: 0, y: 0 }])).toEqual([]);
    });
  });
});

describe('scrub-snap', () => {
  /** An input whose thumb travels 300 pixels. */
  const INPUT = 300 + SCRUB_THUMB_PX;

  describe('snapsToStart', () => {
    it('takes a handle within a few pixels of the seat as the start', () => {
      // A 300-pixel track: one pixel is a little over three thousandths.
      const perPixel = 1000 / 300;
      expect(snapsToStart(1, 0, INPUT)).toBe(true);
      expect(snapsToStart(SCRUB_SNAP_PX * perPixel, 0, INPUT)).toBe(true);
      expect(snapsToStart((SCRUB_SNAP_PX + 1) * perPixel, 0, INPUT)).toBe(false);
    });

    it('finds a seat part way along the track, from either side', () => {
      expect(snapsToStart(395, 400, INPUT)).toBe(true);
      expect(snapsToStart(405, 400, INPUT)).toBe(true);
      expect(snapsToStart(300, 400, INPUT)).toBe(false);
    });

    it('measures the tolerance on screen, so a wide track asks for more care', () => {
      expect(snapsToStart(10, 0, INPUT)).toBe(true);
      expect(snapsToStart(10, 0, 1200 + SCRUB_THUMB_PX)).toBe(false);
    });

    it("measures over the thumb's travel, not the whole input", () => {
      // A 300-pixel input spreads its thousandths over 276 pixels, so 21 of
      // them are under six pixels and still the start.
      expect(snapsToStart(21, 0, 300)).toBe(true);
      expect(snapsToStart(22, 0, 300)).toBe(false);
    });

    it('has no seat to snap to on a row without one', () => {
      expect(snapsToStart(0, undefined, INPUT)).toBe(false);
    });
  });
});

describe('joint-letters', () => {
  /**
   * The one rule two callers share: the editor naming a joint the reader has
   * just drawn, and the reader naming a seal an old payload stored under an
   * interior name. The claims below are the ones both of them depend on.
   */
  describe('the next free letter', () => {
    const taken = (...ids: string[]) => new Set(ids);

    it('is the one after the highest letter in use', () => {
      expect(nextFreeLetter(taken())).toBe('A');
      expect(nextFreeLetter(taken('A', 'B', 'C'))).toBe('D');
      // A gap below the highest is left alone: a drawing being built up counts
      // forward, and reusing B here would read as the deleted joint coming back.
      expect(nextFreeLetter(taken('A', 'C'))).toBe('D');
    });

    it('walks past an interior name rather than counting it', () => {
      // `A1` has no place in the alphabet, which is what keeps the joints
      // nothing ever shows from pushing the next letter along.
      expect(nextFreeLetter(taken('A', 'A1', 'B'))).toBe('C');
    });

    it('carries on into lower case, and then fills the gaps', () => {
      expect(nextFreeLetter(taken('Z'))).toBe('a');
      const all = new Set(JOINT_ALPHABET);
      all.delete('Q');
      expect(nextFreeLetter(all), 'the only gap left').toBe('Q');
    });

    it('gives a two-letter name once the alphabet is spent', () => {
      expect(nextFreeLetter(new Set(JOINT_ALPHABET))).toBe('AA');
    });

    it('knows a shown name from a hidden one', () => {
      expect(isLetteredId('A')).toBe(true);
      expect(isLetteredId('AB')).toBe(true);
      expect(isLetteredId('A1')).toBe(false);
      expect(isLetteredId('')).toBe(false);
    });
  });

  describe('interior names', () => {
    it('hang off the part’s own mount and number from one', () => {
      expect(interiorNames('A', 2, new Set(['A']))).toEqual(['A1', 'A2']);
    });

    it('skip a name a neighboring part already took', () => {
      // Two cylinders can share a mount and would otherwise ask for the same one.
      expect(interiorNames('A', 1, new Set(['A', 'A1']))).toEqual(['A2']);
    });
  });
});

describe('joint-distances', () => {
  const a = new RevJoint('A', 0, 0);
  const b = new RevJoint('B', 2, 0);
  const c = new RevJoint('C', 2, 2);
  const d = new RevJoint('D', 4, 0);
  const e = new RevJoint('E', 6, 0);
  function assembly() {
    const triangle = new RealLink('ABC', [a, b, c]);
    const bar = new RealLink('BD', [b, d]);
    const compound = new RealLink('ABCD', [a, b, c, d]);
    compound.subset = [triangle, bar];
    return { triangle, bar, compound };
  }
  /** Three bars welded end to end: A–B–D–E. */
  function chain() {
    const ab = new RealLink('AB', [a, b]);
    const bd = new RealLink('BD', [b, d]);
    const de = new RealLink('DE', [d, e]);
    const body = new RealLink('ABDE', [a, b, d, e]);
    body.subset = [ab, bd, de];
    return { ab, bd, de, body };
  }
  const joints = (rows: ReturnType<typeof distanceNeighbors>) => rows.map((row) => row.joint);

  describe('Distance to Joints', () => {
    it('at a weld lists the plate it is on and the far end of each bar', () => {
      const { compound, bar } = assembly();
      const rows = distanceNeighbors(b, [compound], () => false);
      expect(joints(rows)).toEqual([a, c, d]);
      expect(rows.find((row) => row.joint === d)?.bar).toBe(bar);
      expect(rows.filter((row) => row.joint !== d).every((row) => row.bar === undefined)).toBe(
        true
      );
      expect(joints(distanceNeighbors(d, [compound], () => false))).toEqual([b]);
    });

    it('lists only the neighbors along a chain of bars, never its far end', () => {
      const { body, ab, bd, de } = chain();
      expect(distanceNeighbors(a, [body], () => false)).toEqual([{ joint: b, bar: ab }]);
      expect(distanceNeighbors(b, [body], () => false)).toEqual([
        { joint: a, bar: ab },
        { joint: d, bar: bd },
      ]);
      expect(distanceNeighbors(e, [body], () => false)).toEqual([{ joint: d, bar: de }]);
    });

    it('lists nothing for a bar on its own, whose Length is on its panel', () => {
      const lone = new RealLink('AB', [a, b]);
      expect(distanceNeighbors(a, [lone], () => false)).toEqual([]);
    });

    it('omits cylinder members even when they have three joints', () => {
      const { triangle, bar, compound } = assembly();
      expect(distanceNeighbors(b, [compound], (link) => link === triangle || link === bar)).toEqual(
        []
      );
    });
  });

  describe('a welded bar holding its length', () => {
    it('reaches the solver and wears a chip', () => {
      const { body, bd } = chain();
      bd.hold = 'length';
      expect(heldBars([body]).map((bar) => [bar.id, bar.hold, bar.a, bar.b])).toEqual([
        ['BD', 'length', 'B', 'D'],
      ]);
      expect(holdChips([body], []).map((chip) => chip.id)).toEqual(['BD']);
    });
  });

  describe('picking a welded body', () => {
    it('selects the body on every click', () => {
      const { triangle, bar, compound } = assembly();
      expect(pickLink([compound], triangle, undefined, () => true)).toBe(compound);
      expect(pickLink([compound], compound, compound, (one) => one === bar)).toBe(compound);
      expect(pickLink([compound], triangle, compound, () => true)).toBe(compound);
    });

    it('still reaches a cylinder member welded into it on the second click', () => {
      const { triangle, bar, compound } = assembly();
      const member = (link: RealLink) => link === bar;
      expect(pickLink([compound], bar, undefined, () => true, member)).toBe(compound);
      expect(pickLink([compound], compound, compound, (one) => one === bar, member)).toBe(bar);
      expect(pickLink([compound], triangle, bar, () => true, member)).toBe(compound);
    });
  });

  describe('Fixed and Moves for a Distance to Joints row', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4, 0);
    const bar = new RealLink('AB', [a, b]);
    const none = new Set<string>();

    it('fixes the selected joint and moves the one the row names', () => {
      expect(distanceRowEnds(a, { joint: b, bar }, 'unheld', none)).toEqual({
        anchor: a,
        moving: b,
      });
      // A neighbor on a plate has no bar of its own, and moves the same way.
      expect(distanceRowEnds(a, { joint: b }, 'unheld', none)).toEqual({ anchor: a, moving: b });
    });

    it('follows the hold solver where it decides which end gives', () => {
      expect(distanceRowEnds(a, { joint: b, bar }, new Set(['A']), none)).toEqual({
        anchor: b,
        moving: a,
      });
      expect(distanceRowEnds(a, { joint: b, bar }, new Set(['B']), none)).toEqual({
        anchor: a,
        moving: b,
      });
      // Both ends may move, so neither is fixed.
      expect(distanceRowEnds(a, { joint: b, bar }, new Set(['A', 'B']), none)).toBeUndefined();
    });

    it('marks nothing on a row whose joint is locked, which cannot be typed into', () => {
      expect(distanceRowEnds(a, { joint: b, bar }, 'unheld', new Set(['B']))).toBeUndefined();
    });
  });
});

describe('rigid-link-drag', () => {
  // A pin between two fixed distances is immovable; the body hanging from it
  // still has one rotation. These are geometric constraints, not a joint Lock.
  describe('a rigid body carried beside fixed dimensions', () => {
    const joints: HoldJoint[] = [
      { id: 'A', x: -3, y: 0, fixed: true },
      { id: 'B', x: 0, y: 4, fixed: false },
      { id: 'C', x: 3, y: 0, fixed: true },
      { id: 'E', x: 4, y: 5, fixed: false },
    ];
    const anchors: HoldBar[] = ['A', 'C'].map((id) => ({
      id: id + 'B',
      a: id,
      b: 'B',
      hold: 'length',
      length: 5,
      angle: Math.atan2(4, -joints.find((joint) => joint.id === id)!.x),
    }));
    const body = joints.filter((joint) => ['B', 'E'].includes(joint.id));

    it('swings about an endpoint immobilized by neighboring holds', () => {
      const goals = linkDragGoals(body, { x: 2, y: 6 });
      const solved = settleHolds(joints, [...anchors, ...rigidBodyHolds(body)], goals);
      expect(solved.satisfied).toBe(true);
      expect(solved.immovable).toEqual(['B']);
      expect(solved.positions.has('B')).toBe(false);
      const end = solved.positions.get('E')!;
      expect(Math.hypot(end.x, end.y - 4)).toBeCloseTo(Math.sqrt(17), 6);
      expect(Math.hypot(end.x - 4, end.y - 5)).toBeGreaterThan(0.1);
    });

    it('leaves a body with both endpoints fixed entirely still', () => {
      const fixed = joints.map((joint) => ({ ...joint, fixed: true }));
      const solved = settleHolds(
        fixed,
        [...anchors, ...rigidBodyHolds(body)],
        linkDragGoals(body, { x: 2, y: 6 })
      );
      expect(solved.satisfied).toBe(true);
      expect(solved.positions.size).toBe(0);
    });
  });

  it('refuses a mirrored body even though all pairwise distances are the same', () => {
    const body = [
      { id: 'A', x: 0, y: 0 },
      { id: 'B', x: 3, y: 0 },
      { id: 'C', x: 1, y: 2 },
    ];
    const mirrored = new Map(body.map((p) => [p.id, { x: p.x, y: -p.y }]));
    expect(rigidDragMap(body, mirrored)).toBeUndefined();
  });
});

describe('rigid-bodies', () => {
  const at = (id: string) => new RevJoint(id, 0, 0);

  describe('rigid bodies', () => {
    it('leaves links that share one joint as separate bodies', () => {
      const [a, b, c] = ['A', 'B', 'C'].map(at);
      const bodies = groupRigidBodies([new RealLink('AB', [a, b]), new RealLink('BC', [b, c])]);

      expect(new Set(bodies.values()).size).toBe(2);
    });

    // Two bodies pinned at two points cannot move relative to each other, so the
    // second pin constrains nothing the first did not already.
    it('merges links that share two joints into one body', () => {
      const [a, b, c] = ['A', 'B', 'C'].map(at);
      const bodies = groupRigidBodies([new RealLink('ABC', [a, b, c]), new RealLink('AB', [a, b])]);

      expect(new Set(bodies.values()).size).toBe(1);
    });

    it('merges transitively, so a chain of overlaps is one body', () => {
      const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(at);
      const bodies = groupRigidBodies([
        new RealLink('AB', [a, b]),
        new RealLink('ABC', [a, b, c]),
        new RealLink('ACD', [a, c, d]),
      ]);

      expect(new Set(bodies.values()).size).toBe(1);
    });

    // Keyed by joint ids rather than by body, so the same redundancy is still
    // recognizable after an edit that renames or fuses the bodies holding it.
    it('reports which joints are held twice, and nothing when none are', () => {
      const [a, b, c] = ['A', 'B', 'C'].map(at);
      const twice = new RealLink('AB', [a, b]);
      const ternary = new RealLink('ABC', [a, b, c]);

      expect([...redundantlyHeldJointSets([twice, ternary])]).toEqual(['A|B']);
      expect(redundantlyHeldJointSets([new RealLink('BC', [b, c]), twice]).size).toBe(0);
    });

    it('names the same joints whether or not the bodies holding them were renamed', () => {
      const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(at);
      const before = redundantlyHeldJointSets([
        new RealLink('AB', [a, b]),
        new RealLink('ABC', [a, b, c]),
      ]);
      const after = redundantlyHeldJointSets([
        new RealLink('AB', [a, b]),
        new RealLink('ABCD', [a, b, c, d]),
      ]);

      expect([...after].every((held) => before.has(held))).toBe(true);
    });

    it('counts shared joints by id rather than by object identity', () => {
      const first = new RealLink('AB', [at('A'), at('B')]);
      const second = new RealLink('BC', [at('B'), at('C')]);

      expect(sharedJointCount(first, second)).toBe(1);
    });
  });
});

describe('uniform-body', () => {
  // Checked against the closed forms every statics text carries, not against the
  // implementation: a rod is mL²/12, a rectangular plate m(w²+h²)/12, a triangle
  // m(a²+b²+c²)/36. Auto-derived mass properties are only worth having if they
  // are the numbers the textbook would print.

  describe('a uniform body over a link skeleton', () => {
    it('treats two joints as a slender rod', () => {
      const body = uniformBodyOf([
        { x: 1, y: 2 },
        { x: 4, y: 6 },
      ]);
      expect(body.centroid.x).toBeCloseTo(2.5, 12);
      expect(body.centroid.y).toBeCloseTo(4, 12);
      expect(body.gyrationSq).toBeCloseTo(25 / 12, 12);
    });

    it('treats four corners as a rectangular plate', () => {
      const body = uniformBodyOf([
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 2 },
        { x: 0, y: 2 },
      ]);
      expect(body.centroid.x).toBeCloseTo(3, 12);
      expect(body.centroid.y).toBeCloseTo(1, 12);
      expect(body.gyrationSq).toBeCloseTo((36 + 4) / 12, 12);
    });

    it('treats three joints as a triangular plate', () => {
      const a = { x: 0, y: 0 };
      const b = { x: 4, y: 0 };
      const c = { x: 1, y: 3 };
      const body = uniformBodyOf([a, b, c]);
      expect(body.centroid.x).toBeCloseTo((a.x + b.x + c.x) / 3, 12);
      expect(body.centroid.y).toBeCloseTo((a.y + b.y + c.y) / 3, 12);
      const side = (p: { x: number; y: number }, q: { x: number; y: number }) =>
        (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      expect(body.gyrationSq).toBeCloseTo((side(a, b) + side(b, c) + side(c, a)) / 36, 12);
    });

    it('falls back to the rod when the joints are collinear', () => {
      // A tracer on the bar's own axis must not turn the bar into a zero-area
      // plate; it stays the rod between the farthest pair.
      const body = uniformBodyOf([
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 5, y: 0 },
      ]);
      expect(body.centroid.x).toBeCloseTo(2.5, 12);
      expect(body.gyrationSq).toBeCloseTo(25 / 12, 12);
    });

    it('ignores a joint interior to the hull', () => {
      // The plate is the drawn shape, and the drawn shape is the hull: a joint
      // strictly inside it adds no material.
      const withInterior = uniformBodyOf([
        { x: 0, y: 0 },
        { x: 6, y: 0 },
        { x: 6, y: 2 },
        { x: 0, y: 2 },
        { x: 3, y: 1 },
      ]);
      expect(withInterior.gyrationSq).toBeCloseTo((36 + 4) / 12, 12);
    });

    it('shrugs at duplicates and degenerate input rather than dividing by zero', () => {
      expect(uniformBodyOf([]).gyrationSq).toBe(0);
      expect(uniformBodyOf([{ x: 1, y: 1 }]).gyrationSq).toBe(0);
      const doubled = uniformBodyOf([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 3, y: 0 },
      ]);
      expect(doubled.gyrationSq).toBeCloseTo(9 / 12, 12);
    });
  });
});

describe('mass-units', () => {
  // Issue #142: length, mass and force are chosen separately, and everything else
  // is a product of them -- not a list of every combination of units.

  describe('mass units', () => {
    it('stores mass in the unit that pairs with the length, whatever the reader picked', () => {
      expect(storedMassUnit(LengthUnit.CM)).toBe(MassUnit.GRAM);
      expect(storedMassUnit(LengthUnit.METER)).toBe(MassUnit.KG);
      expect(storedMassUnit(LengthUnit.INCH)).toBe(MassUnit.LBM);
    });

    it('shows grams or kilograms under either metric length', () => {
      for (const length of [LengthUnit.CM, LengthUnit.METER]) {
        expect(displayMassUnit(length, MassUnit.GRAM)).toBe(MassUnit.GRAM);
        expect(displayMassUnit(length, MassUnit.KG)).toBe(MassUnit.KG);
      }
    });

    it('keeps an English drawing in pounds-mass, so no metric mass mixes into it', () => {
      expect(displayMassUnit(LengthUnit.INCH, MassUnit.KG)).toBe(MassUnit.LBM);
      expect(displayMassUnit(LengthUnit.INCH, MassUnit.GRAM)).toBe(MassUnit.LBM);
    });

    it('falls back to storage for a pick that means nothing under a metric length', () => {
      expect(displayMassUnit(LengthUnit.CM, MassUnit.LBM)).toBe(MassUnit.GRAM);
      expect(displayMassUnit(LengthUnit.METER, MassUnit.NULL)).toBe(MassUnit.KG);
    });

    it('makes inertia the mass unit times the length squared', () => {
      expect(inertiaUnitFor(MassUnit.GRAM, LengthUnit.CM)).toBe(InertiaUnit.G_CM2);
      expect(inertiaUnitFor(MassUnit.KG, LengthUnit.CM)).toBe(InertiaUnit.KG_CM2);
      expect(inertiaUnitFor(MassUnit.GRAM, LengthUnit.METER)).toBe(InertiaUnit.G_M2);
      expect(inertiaUnitFor(MassUnit.KG, LengthUnit.METER)).toBe(InertiaUnit.KG_M2);
      expect(inertiaUnitFor(MassUnit.KG, LengthUnit.INCH)).toBe(InertiaUnit.LBM_IN2);
    });

    it('keeps the inertia storage every URL already carries', () => {
      // Centimeters store kg·cm² beside a mass in grams; it predates this file.
      expect(storedInertiaUnit(LengthUnit.CM)).toBe(InertiaUnit.KG_CM2);
      expect(storedInertiaUnit(LengthUnit.METER)).toBe(InertiaUnit.KG_M2);
      expect(storedInertiaUnit(LengthUnit.INCH)).toBe(InertiaUnit.LBM_IN2);
    });

    it('writes a flag only when the reader left the stored mass', () => {
      expect(readsOtherMetricMass(LengthUnit.CM, MassUnit.GRAM)).toBe(false);
      expect(readsOtherMetricMass(LengthUnit.CM, MassUnit.KG)).toBe(true);
      expect(readsOtherMetricMass(LengthUnit.METER, MassUnit.KG)).toBe(false);
      expect(readsOtherMetricMass(LengthUnit.METER, MassUnit.GRAM)).toBe(true);
      expect(readsOtherMetricMass(LengthUnit.INCH, MassUnit.KG)).toBe(false);
    });

    it('reads the flag back as the unit it was written from', () => {
      for (const length of [LengthUnit.CM, LengthUnit.METER, LengthUnit.INCH]) {
        for (const chosen of [MassUnit.GRAM, MassUnit.KG, MassUnit.NULL]) {
          const flag = readsOtherMetricMass(length, chosen);
          expect(displayMassUnit(length, massUnitFromFlag(length, flag))).toBe(
            displayMassUnit(length, chosen)
          );
        }
      }
    });

    it('treats no pick as the length’s own mass, and writes no flag for it', () => {
      // A fixture or template that sets meters and never thinks about mass must
      // encode exactly as it did before the choice existed.
      for (const length of [LengthUnit.CM, LengthUnit.METER, LengthUnit.INCH]) {
        expect(displayMassUnit(length, MassUnit.NULL)).toBe(storedMassUnit(length));
        expect(readsOtherMetricMass(length, MassUnit.NULL)).toBe(false);
      }
      expect(massUnitFromFlag(LengthUnit.METER, false)).toBe(MassUnit.NULL);
    });
  });
});

describe('weld-density', () => {
  describe('weld density', () => {
    it('measures a bar by its length', () => {
      expect(
        materialOfShape([
          { x: 0, y: 0 },
          { x: 3, y: 4 },
        ])
      ).toBeCloseTo(5, 9);
    });

    it('measures a plate by its outline', () => {
      const triangle = [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        { x: 0, y: 4 },
      ];
      expect(materialOfShape(triangle)).toBeCloseTo(12, 9);
    });

    // A tracer point on the bar's own axis leaves the bar a bar.
    it('measures a bar with a point on its axis by its length', () => {
      const onAxis = [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 6, y: 0 },
      ];
      expect(materialOfShape(onAxis)).toBeCloseTo(6, 9);
    });

    // The plate test is uniformBodyOf's own: a tracer a hair off the axis that
    // shapes the body as a rod cannot double the bar's share of a weld's mass.
    it('measures a bar with a point a hair off its axis by its length, as its shape does', () => {
      const nearlyOnAxis = [
        { x: 0, y: 0 },
        { x: 800, y: 0 },
        { x: 400, y: 0.000001 },
      ];
      expect(uniformBodyOf(nearlyOnAxis).gyrationSq).toBeCloseTo((800 * 800) / 12, 3);
      expect(materialOfShape(nearlyOnAxis)).toBeCloseTo(800, 6);
    });

    it('measures a disc by its rim', () => {
      const pin = { x: 0, y: 0 };
      expect(materialOfShape([pin, { x: 2, y: 0 }], pin)).toBeCloseTo(4 * Math.PI, 9);
    });

    it('shares by material, and evenly when there is none', () => {
      expect(sharesOf([6, 2])).toEqual([0.75, 0.25]);
      expect(sharesOf([0, 0])).toEqual([0.5, 0.5]);
    });
  });
});

describe('weld-hold-notice', () => {
  function bar(id: string, a: RevJoint, b: RevJoint): RealLink {
    return new RealLink(id, [a, b], 1, 1, new Coord((a.x + b.x) / 2, (a.y + b.y) / 2));
  }

  describe('weldHoldNotice', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4, 0);
    const c = new RevJoint('C', 4, 3);
    const name = (link: RealLink) => link.id;

    it('says nothing when no bar holds anything', () => {
      expect(weldHoldNotice([bar('AB', a, b), bar('BC', b, c)], name)).toBeUndefined();
    });

    it('names every held bar, whatever it holds', () => {
      const ab = bar('AB', a, b);
      const bc = bar('BC', b, c);
      for (const hold of ['length', 'angle', 'both'] as const) {
        bc.hold = hold;
        expect(weldHoldNotice([ab, bc], name)).toContain('BC');
      }
      ab.hold = 'length';
      const both = weldHoldNotice([ab, bc], name);
      expect(both).toContain('AB');
      expect(both).toContain('BC');
    });
  });

  describe('welding a joint where a bar holds its length', () => {
    function twoBars() {
      const harness = createMechanismHarness();
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4, 0);
      const c = new RevJoint('C', 4, 3);
      const ab = bar('AB', a, b);
      const bc = bar('BC', b, c);
      harness.service.joints.push(a, b, c);
      harness.service.links.push(ab, bc);
      wireGraph(harness.service);
      const news = vi.spyOn(harness.injector.get(NotificationService), 'news');
      return { ...harness, b, ab, bc, news };
    }

    it('keeps the hold and says where to change it', () => {
      const s = twoBars();
      s.bc.hold = 'length';
      s.service.weldJoint(s.b);
      expect(s.b.isWelded).toBe(true);
      expect(s.bc.hold).toBe('length');
      expect(s.news).toHaveBeenCalledWith('weld.holds-kept', expect.stringContaining('BC'));
    });

    it('says nothing when no bar at the joint holds anything', () => {
      const s = twoBars();
      s.service.weldJoint(s.b);
      expect(s.b.isWelded).toBe(true);
      expect(s.news).not.toHaveBeenCalledWith('weld.holds-kept', expect.anything());
    });
  });
});

describe('hold-chips', () => {
  /**
   * Which held values the drawing shows, and on which span.
   *
   * The list used to be the *solver's* bars, and a member's `'length'` hold is
   * deliberately never handed to the solver (decision S5) — so a reader who
   * pressed the padlock on a barrel or a rod got Fixed in the panel, Fixed in the
   * menu, and nothing at all on the canvas. These hold the chip list to what
   * reads as held instead, and to the span each value is actually about.
   */
  describe('the chips a drawing wears', () => {
    it('gives an ordinary bar one chip on its own two joints', () => {
      const bar = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 4, 0)]);
      bar.hold = 'length';
      const [chip, ...rest] = holdChips([bar], []);
      expect(rest).toHaveLength(0);
      expect(chip.id).toBe('AB');
      expect([chip.a.id, chip.b.id]).toEqual(['A', 'B']);
    });

    it('gives a member holding its length a chip on the member’s own span', () => {
      const parts = ram();
      parts.rod.hold = 'length';
      const chips = holdChips(parts.links, cylindersIn(parts.joints));

      expect(chips).toHaveLength(1);
      expect(chips[0].id).toBe(parts.rod.id);
      expect(chips[0].hold).toBe('length');
      // S to B, which is what the Rod panel's Length field states -- not A to B,
      // which is the whole part and is what the Angle is about.
      expect([chips[0].a.id, chips[0].b.id].sort()).toEqual(
        [parts.seal.id, parts.mountB.id].sort()
      );
    });

    it('and the barrel the same, from its mount to the mouth', () => {
      const parts = ram();
      parts.barrel.hold = 'length';
      const [chip] = holdChips(parts.links, cylindersIn(parts.joints));
      expect(chip.id).toBe(parts.barrel.id);
      expect([chip.a.id, chip.b.id].sort()).toEqual([parts.mountA.id, parts.inner.id].sort());
    });

    it('states the cylinder’s angle once, across the joints at its ends', () => {
      // One angle for the whole part (decision D10), carried by whichever member
      // the flag happens to be written on -- so it is one chip however many
      // members read as holding it, and it spans the pair a reader can see.
      const parts = ram();
      parts.barrel.hold = 'angle';
      parts.rod.hold = 'length';
      const chips = holdChips(parts.links, cylindersIn(parts.joints));

      const angles = chips.filter((chip) => chip.hold === 'angle');
      expect(angles).toHaveLength(1);
      expect([angles[0].a.id, angles[0].b.id]).toEqual([parts.mountA.id, parts.mountB.id]);
      expect(chips.filter((chip) => chip.hold === 'length')).toHaveLength(1);
    });

    it('keeps a member’s chip once its mount has been welded into a bracket', () => {
      // A welded member is a subset leaf and is not in the top-level list at all,
      // and a fixed length is just as fixed for that. Asking the cylinders rather
      // than the links is what keeps it drawn.
      const parts = ram();
      weldBracketOnto(parts, parts.mountA, parts.barrel, 'AX', { x: -3, y: 4 });
      parts.barrel.hold = 'length';
      const chips = holdChips(parts.links, cylindersIn(parts.joints));

      expect(chips.map((chip) => chip.id)).toEqual([parts.barrel.id]);
    });

    it('never reports a member twice, once as a bar and once as a member', () => {
      const parts = ram();
      parts.barrel.hold = 'length';
      parts.rod.hold = 'angle';
      const chips = holdChips(parts.links, cylindersIn(parts.joints));
      expect(chips).toHaveLength(2);
      expect(new Set(chips.map((chip) => `${chip.id}:${chip.hold}`)).size).toBe(2);
    });
  });
});

describe('link-attachment', () => {
  const S = MODEL_SCALE;

  describe('link-attachment', () => {
    it('anchors at the link CoM for a plain bar', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4 * S, 2 * S);
      const bar = new RealLink('AB', [a, b], 1, 1);

      const start = linkAttachStartPoint(bar);
      expect(start.x).toBeCloseTo(2 * S, 6);
      expect(start.y).toBeCloseTo(1 * S, 6);
    });

    it('anchors at the selected sub-link CoM on a welded compound link', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4 * S, 0);
      const c = new RevJoint('C', 4 * S, 4 * S);
      const ab = new RealLink('AB', [a, b], 1, 1);
      const bc = new RealLink('BC', [b, c], 1, 1);
      const compound = new RealLink('ABC', [a, b, c], 2, 1);
      compound.subset = [ab, bc];
      compound.lastSelectedSublink = null;
      expect(compoundAttachmentRefusal(compound)).toBeDefined();

      compound.lastSelectedSublink = bc;
      expect(compoundAttachmentRefusal(compound)).toBeUndefined();
      const start = linkAttachStartPoint(compound);
      expect(start.x).toBeCloseTo(4 * S, 6);
      expect(start.y).toBeCloseTo(2 * S, 6);
    });

    it('falls back to geometric centroid when CoM sits directly on a joint (e.g. disc link)', () => {
      const o = new RevJoint('O', 0, 0, false, true);
      const a = new RevJoint('A', 4 * S, 0);
      const disc = new RealLink('OA', [o, a], 1, 1);
      disc.isCircle = true;
      disc.CoM = new Coord(0, 0);

      const start = linkAttachStartPoint(disc);
      expect(start.x).toBeCloseTo(2 * S, 6);
      expect(start.y).toBeCloseTo(0, 6);
    });

    it('never anchors on an existing joint, so a second Link press does not stack one', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4 * S, 0);
      const c = new RevJoint('C', 2 * S, 0);
      const bar = new RealLink('ABC', [a, b, c], 1, 1);
      bar.CoM = new Coord(2 * S, 0);

      const start = linkAttachStartPoint(bar);
      for (const joint of [a, b, c]) {
        expect(Math.hypot(joint.x - start.x, joint.y - start.y)).toBeGreaterThan(1e-6);
      }
      expect(start.y).toBeCloseTo(0, 6);
    });

    it('refuses a picked sub-link that is a cylinder member', () => {
      const a = new RevJoint('A', 0, 0);
      const b = new RevJoint('B', 4 * S, 0);
      const c = new RevJoint('C', 4 * S, 4 * S);
      const barrel = new RealLink('AB', [a, b], 1, 1);
      const bracket = new RealLink('BC', [b, c], 1, 1);
      const compound = new RealLink('ABC', [a, b, c], 2, 1);
      compound.subset = [barrel, bracket];
      const member = (link: RealLink) => link === barrel;

      compound.lastSelectedSublink = barrel;
      expect(compoundAttachmentRefusal(compound, member)?.short).toBe('part of a cylinder');
      compound.lastSelectedSublink = bracket;
      expect(compoundAttachmentRefusal(compound, member)).toBeUndefined();
    });
  });
});

describe('graft-joint', () => {
  describe('a tracer on a compound primitive', () => {
    it('grows only that primitive while connecting the new point to the entire rigid body', () => {
      const a = new RevJoint('A', 0, 0),
        b = new RevJoint('B', 2, 1),
        c = new RevJoint('C', 4, 0);
      const ab = new RealLink('AB', [a, b]),
        bc = new RealLink('BC', [b, c]);
      const root = new RealLink('ABC', [a, b, c]);
      root.subset = [ab, bc];
      const d = new RevJoint('D', 1, 0.8);
      graftJoint(d, ab, root);
      expect(ab.joints).toEqual([a, b, d]);
      expect(bc.joints).toEqual([b, c]);
      expect(root.joints).toEqual([a, b, c, d]);
      expect(d.links).toEqual([root]);
      expect(d.connectedJoints).toEqual([a, b, c]);
      expect(c.connectedJoints).toContain(d);
      expect(ab.fixedLocations.some((location) => location.id === 'D')).toBe(true);
      expect(root.fixedLocations.some((location) => location.id === 'D')).toBe(true);
      expect(root.d).not.toContain('NaN');
    });
  });
});

describe('link-hold-both', () => {
  /**
   * A bar may hold its length and its angle at once (#309). That is not a Lock:
   * the bar keeps its shape and its direction, and may still slide sideways.
   */

  /** A free bar A-B, 4 long, at 0 degrees, with `hold`. */
  function bar(hold: LinkHold, groundA = false) {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4, 0);
    a.ground = groundA;
    const ab = new RealLink('AB', [a, b]);
    a.links.push(ab);
    b.links.push(ab);
    ab.hold = hold;
    return { a, b, ab };
  }

  describe('a hold on both values', () => {
    it('adds and removes one value at a time', () => {
      expect(holdWith(undefined, 'length', true)).toBe('length');
      expect(holdWith('length', 'angle', true)).toBe('both');
      expect(holdWith('both', 'length', false)).toBe('angle');
      expect(holdWith('angle', 'angle', false)).toBeUndefined();
      expect(holdWith('both', 'angle', true)).toBe('both');
      expect([holdsLength('both'), holdsAngle('both')]).toEqual([true, true]);
      expect(heldValues('both')).toEqual(['length', 'angle']);
      expect(heldValues(undefined)).toEqual([]);
    });

    it('is two constraints to the solver, one per value', () => {
      const { ab } = bar('both');
      expect(heldBars([ab]).map((entry) => entry.hold)).toEqual(['length', 'angle']);
    });

    it('lets the bar slide sideways without turning or stretching', () => {
      const { a, b, ab } = bar('both');
      const joints = holdJoints([a, b], () => false);
      const out = settleHolds(joints, heldBars([ab]), [{ id: 'A', x: 1, y: 2 }]);
      expect(out.satisfied).toBe(true);
      const movedA = out.positions.get('A')!;
      const movedB = out.positions.get('B')!;
      expect(movedA.x).toBeCloseTo(1, 6);
      expect(movedA.y).toBeCloseTo(2, 6);
      // B carried along exactly: same length, same direction.
      expect(movedB.x).toBeCloseTo(5, 6);
      expect(movedB.y).toBeCloseTo(2, 6);
    });

    it('leaves a bar with one locked end no freedom at all, unlike one hold alone', () => {
      const both = bar('both', true);
      const pinned = holdJoints([both.a, both.b], (joint) => joint.ground);
      const stuck = settleHolds(pinned, heldBars([both.ab]), [{ id: 'B', x: 3, y: 3 }]);
      expect(stuck.immovable).toEqual(['B']);

      const one = bar('length', true);
      const free = holdJoints([one.a, one.b], (joint) => joint.ground);
      expect(settleHolds(free, heldBars([one.ab]), [{ id: 'B', x: 3, y: 3 }]).immovable).toEqual(
        []
      );
    });

    it('wears a chip for each value', () => {
      const { ab } = bar('both');
      expect(holdChips([ab], []).map((chip) => chip.hold)).toEqual(['length', 'angle']);
    });
  });

  describe('a hold on both values, through the URL', () => {
    function reopen(source: MechanismService): MechanismService {
      const decoder = new StringTranscoder();
      decoder.decodeURL(encodeUrlOf(source, new SettingsService()));
      const target = {
        joints: [],
        links: [],
        forces: [],
        mechanismTimeStep: 0,
      } as unknown as MechanismService;
      new MechanismBuilder(target, decoder, new SettingsService(), new ActiveObjService()).build(
        false
      );
      return target;
    }

    function fourBar() {
      const harness = createMechanismHarness();
      const decoder = new StringTranscoder();
      decoder.decodeURL(TEMPLATE_LINKAGES['4-Bar']);
      new MechanismBuilder(harness.service, decoder, harness.settings, harness.active).build(true);
      return harness.service;
    }

    const holdsOf = (service: MechanismService) =>
      Object.fromEntries(
        service.links
          .filter((link): link is RealLink => link instanceof RealLink && link.hold !== undefined)
          .map((link) => [link.id, link.hold])
      );

    it('comes back holding both, beside a bar holding one', () => {
      const service = fourBar();
      const [first, second] = service.links as RealLink[];
      first.hold = 'both';
      second.hold = 'angle';
      expect(holdsOf(reopen(service))).toEqual({ [first.id]: 'both', [second.id]: 'angle' });
    });

    it('writes a single hold exactly as before, so old links read the same', () => {
      const service = fourBar();
      const [first] = service.links as RealLink[];
      first.hold = 'length';
      const url = encodeUrlOf(service, new SettingsService());
      expect(url).toContain(`Hl${first.id}`);
      expect(url).not.toContain(`Ha${first.id}`);
      expect(holdsOf(reopen(service))).toEqual({ [first.id]: 'length' });
    });
  });
});

describe('link.circular', () => {
  /**
   * A crank drawn as the disc it sweeps.
   *
   * The rule the drawing rests on is that a disc needs a center, and the only
   * center a link can offer without being asked is the one pin it turns about.
   * Everything here is about that rule holding when the mechanism changes under
   * it -- the flag outlives a ground being removed, so the answer has to come
   * from the joints every time rather than from what was true when it was set.
   */

  /** A grounded crank: pin at the origin, throw out to (3, 4) -- a reach of 5. */
  function crank(): { link: RealLink; ground: RevJoint; throwPin: RevJoint } {
    const ground = new RevJoint('A', 0, 0, false, true);
    const throwPin = new RevJoint('B', 3, 4);
    return { link: new RealLink('AB', [ground, throwPin]), ground, throwPin };
  }

  /** Every number in a path string, in the order it is written. */
  function numbersIn(path: string): number[] {
    return (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  }

  // The object scale is process-wide static state shared with every other spec
  // file in the worker, so pin it for the file and put it back.
  let previousObjectScale: number;
  beforeEach(() => {
    previousObjectScale = SettingsService.objectScale;
    SettingsService._objectScale.next(1);
  });
  afterEach(() => {
    SettingsService._objectScale.next(previousObjectScale);
  });

  describe('a link drawn as a circle', () => {
    it('is offered on a grounded crank and nowhere else', () => {
      expect(crank().link.canBeCircular()).toBe(true);

      // No ground: a coupler has no fixed center, so no disc to draw about.
      const floating = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 3, 4)]);
      expect(floating.canBeCircular()).toBe(false);

      // Two grounds: a frame, which does not turn at all.
      const frame = new RealLink('AB', [
        new RevJoint('A', 0, 0, false, true),
        new RevJoint('B', 3, 4, false, true),
      ]);
      expect(frame.canBeCircular()).toBe(false);

      // A grounded slot anchors a slide, not a pivot.
      const slotted = new RealLink('AB', [
        new PrisJoint('A', 0, 0, false, true),
        new RevJoint('B', 3, 4),
      ]);
      expect(slotted.canBeCircular()).toBe(false);
    });

    it('draws a disc on the ground pin, wide enough to hold every joint', () => {
      const { link, ground } = crank();
      link.isCircle = true;
      link.reComputeDPath();

      expect(link.d).toMatch(/^M /);
      expect(link.d).not.toMatch(/NaN|Infinity/);

      // Two semicircle arcs of one radius: reach plus the half-width every bar's
      // end cap is already drawn with, so the disc covers what the bar covered.
      const radius = 5 + barHalfWidth(SettingsService.objectScale);
      const numbers = numbersIn(link.d);
      expect(numbers[0]).toBeCloseTo(ground.x - radius, 6);
      expect(numbers[1]).toBeCloseTo(ground.y, 6);
      // Two arcs and no straight edge. The arc count alone proves nothing — an
      // ordinary two-joint bar is also drawn with exactly two, one per end cap —
      // so what separates a disc from a bar is that a disc has no sides.
      expect(link.d.match(/A /g)?.length).toBe(2);
      expect(link.d).not.toMatch(/ L /);

      // A disc has no edges, so there is nothing to attach a joint along.
      expect(link.externalLines).toEqual([]);
      expect(link.initialExternalLines).toEqual([]);
    });

    it('grows to cover a tracer point added past the throw', () => {
      const { link, ground } = crank();
      link.isCircle = true;
      link.joints.push(new RevJoint('C', 0, 9));
      link.reComputeDPath();

      const radius = 9 + barHalfWidth(SettingsService.objectScale);
      expect(numbersIn(link.d)[0]).toBeCloseTo(ground.x - radius, 6);
    });

    it('comes back as a bar when the ground it was centered on is removed', () => {
      const { link, ground } = crank();
      link.isCircle = true;
      link.reComputeDPath();
      const asDisc = link.d;

      ground.ground = false;
      link.reComputeDPath();
      expect(link.canBeCircular()).toBe(false);
      // A bar, stated as geometry rather than as "not the string it was": it has
      // sides, which a disc never does, and it says so itself.
      expect(link.d).toMatch(/ L /);
      expect(link.drawnAsDisc).toBe(false);
      // The bar has edges again, which is how the rest of the app knows it can
      // hang a joint on one.
      expect(link.externalLines.length).toBeGreaterThan(0);

      // The choice was not thrown away, only ignored: grounding it again is
      // enough to get the disc back, without having to ask for it a second time.
      ground.ground = true;
      link.reComputeDPath();
      expect(link.d).toBe(asDisc);
    });

    it('is inherited by the copy of a link, so every solved frame is a disc too', () => {
      const { link } = crank();
      link.isCircle = true;
      link.reComputeDPath();

      // What Mechanism does per timestep: rebuild the link against moved joints,
      // handing the previous one in as the source of its visual geometry.
      const moved = new RealLink(
        'AB',
        [new RevJoint('A', 0, 0, false, true), new RevJoint('B', -4, 3)],
        undefined,
        undefined,
        undefined,
        undefined,
        link
      );
      expect(moved.isCircle).toBe(true);

      // The same circle, though not the same string: the copy is the original
      // rigidly rotated, so the path now starts at a different point of the same
      // rim. Center and radius are what "the same disc" means.
      const turned = numbersIn(moved.d);
      const radius = 5 + barHalfWidth(SettingsService.objectScale);
      expect(turned[2]).toBeCloseTo(radius, 6);
      expect(Math.hypot(turned[0], turned[1])).toBeCloseTo(radius, 6);
    });
  });
});

describe('link-skeleton', () => {
  const bar = (...points: [number, number][]) =>
    ({ joints: points.map(([x, y]) => ({ x, y })) }) as unknown as Link;

  /** The corners a path visits, in order. */
  const corners = (path: string): string[] =>
    [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => `${x},${y}`);

  /** A path's rim, as the center and radius its two half-circle arcs describe. */
  const rimOf = (path: string) => {
    const number = String.raw`(-?[\d.e-]+)`;
    const rim = new RegExp(
      `^M ${number} ${number} A ${number} ${number} 0 0 1 ${number} ${number} ` +
        `A ${number} ${number} 0 0 1 ${number} ${number} Z`
    ).exec(path);
    if (!rim) return undefined;
    const [left, y, r, , right] = rim.slice(1).map(Number);
    return { x: (left + right) / 2, y, r };
  };

  /** The far end of every spoke, keyed by nothing but where it lands. */
  const spokesOf = (path: string, from: { x: number; y: number }) =>
    [...path.matchAll(/M (-?[\d.e-]+) (-?[\d.e-]+) L (-?[\d.e-]+) (-?[\d.e-]+)/g)].map(
      ([, x0, y0, x, y]) => {
        expect(+x0).toBeCloseTo(from.x, 9);
        expect(+y0).toBeCloseTo(from.y, 9);
        return { x: +x, y: +y };
      }
    );

  const linkIn = (links: Link[], id: string) => links.find((link) => link.id === id) as RealLink;

  describe('linkSkeletonPath', () => {
    it('draws a two-joint bar as the line between its joints', () => {
      expect(linkSkeletonPath(bar([0, 0], [4, 1]))).toBe('M 0 0 L 4 1');
    });

    it('traces a plate round its outside rather than in the order its joints were made', () => {
      // Made corner, far corner, corner, corner: joined in order, a bow tie.
      const path = linkSkeletonPath(bar([0, 0], [2, 1], [2, 0], [0, 1]));
      const ring = corners(path);
      expect(ring.length).toBe(4);
      expect(path.endsWith('Z')).toBe(true);
      // Each step along the ring is a side of the rectangle, never a diagonal.
      const at = ring.map((c) => c.split(',').map(Number));
      for (let i = 0; i < 4; i++) {
        const [a, b] = [at[i], at[(i + 1) % 4]];
        expect(a[0] === b[0] || a[1] === b[1]).toBe(true);
      }
    });

    it('leaves a joint inside the plate off its outline', () => {
      const ring = corners(linkSkeletonPath(bar([0, 0], [4, 0], [1, 1], [2, 4])));
      expect(ring).not.toContain('1,1');
      expect(ring.length).toBe(3);
    });
  });

  // A link drawn as a disc (`RealLink.isCircle`) is a disc in the Schematic too:
  // its rim, about the pin it turns on, and a spoke to each of its other joints.
  // It used to be traced as the outline of its joints, so a flywheel drew as a
  // line through its axle and a locomotive's wheels as three short cranks.
  describe('linkSkeletonPath of a link drawn as a disc', () => {
    const engine = buildMechanism(flywheelSliderCrankFixture());
    const flywheel = linkIn(engine.links, 'ABR');

    it('draws the rim about the ground pin, through its outermost joint', () => {
      const rim = rimOf(linkSkeletonPath(flywheel));
      expect(rim).toEqual({ x: 0, y: 0, r: 1.4 });
    });

    it('runs a spoke from the pivot to every other joint, crank pin and rim pin alike', () => {
      const spokes = spokesOf(linkSkeletonPath(flywheel), { x: 0, y: 0 });
      expect(spokes).toEqual([
        { x: 1, y: 0 },
        { x: -1.4, y: 0 },
      ]);
    });

    it('keeps the rim on the pin centers, inside the disc Standard fills', () => {
      // Standard reaches past the outermost pin by a bar's half-width; a line
      // through the pin is how every other schematic body meets its joints.
      const standard = /A (-?[\d.e-]+) /.exec(flywheel.d)!;
      expect(+standard[1]).toBeGreaterThan(rimOf(linkSkeletonPath(flywheel))!.r);
    });

    it('bands a picked disc along the same rim and spokes', () => {
      expect(haloPath(flywheel, [])).toBe(linkSkeletonPath(flywheel));
    });

    it('is traced as its joints again once it has no ground pin to turn about', () => {
      const unmounted = buildMechanism(flywheelSliderCrankFixture());
      const wheel = linkIn(unmounted.links, 'ABR');
      (wheel.joints.find((joint) => joint.id === 'A') as RealJoint).ground = false;
      const path = linkSkeletonPath(wheel);
      expect(path).not.toContain('A');
      expect(rimOf(path)).toBeUndefined();
    });

    it('draws nothing but its joints for a link that was never a disc', () => {
      const [b, c] = linkIn(engine.links, 'BC').joints;
      expect(linkSkeletonPath(linkIn(engine.links, 'BC'))).toBe(`M ${b.x} ${b.y} L ${c.x} ${c.y}`);
    });
  });

  describe('the coupled drive wheels, drawn in the Schematic as they turn', () => {
    const locomotive = buildMechanism(coupledDriveWheelsFixture());
    const wheels = [
      { id: 'ABC', axle: 'A', crank: 'B' },
      { id: 'DEF', axle: 'D', crank: 'E' },
      { id: 'GHI', axle: 'G', crank: 'H' },
    ];

    it('keeps every wheel a rim of one size about its own axle, its spoke on the crank pin', () => {
      const frames = locomotive.mechanism.links;
      // A quarter turn apart, and the first and last frames.
      const sampled = [0, 90, 180, 270, frames.length - 1];
      for (const step of sampled) {
        for (const { id, axle, crank } of wheels) {
          const wheel = linkIn(frames[step], id);
          const at = (joint: string) => wheel.joints.find((j) => j.id === joint)!;
          const path = linkSkeletonPath(wheel);
          const rim = rimOf(path)!;
          expect(rim, `${id} at ${step}`).toBeDefined();
          expect(rim.x).toBeCloseTo(at(axle).x, 9);
          expect(rim.y).toBeCloseTo(at(axle).y, 9);
          expect(rim.r).toBeCloseTo(1.2, 3);
          const pin = at(crank);
          const onPin = spokesOf(path, at(axle)).some(
            (end) => Math.hypot(end.x - pin.x, end.y - pin.y) < 1e-9
          );
          expect(onPin, `${id} at ${step}`).toBe(true);
        }
      }
    });

    it('turns the crank pins, so the spokes are what shows the wheels going round', () => {
      const frames = locomotive.mechanism.links;
      const crankPin = (step: number) =>
        spokesOf(linkSkeletonPath(linkIn(frames[step], 'DEF')), { x: 3, y: 0 })[0];
      const start = crankPin(0);
      const later = crankPin(90);
      expect(Math.hypot(later.x - start.x, later.y - start.y)).toBeGreaterThan(0.5);
    });
  });
});

describe('link.com-anchor', () => {
  /**
   * What a hand-placed center of mass is held against while the mechanism is
   * being edited.
   *
   * The three answers differ only when the link moves, so every test here places
   * the point, moves something, and asks where the point went. `customCoMFromOffset`
   * is what MechanismService consults on each update, so it stands in for "the
   * user dragged something" throughout.
   */

  /** A bar from (0,0) to (10,0), with its center of mass placed at (4,3). */
  function bar(): { link: RealLink; a: RevJoint; b: RevJoint } {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 10, 0);
    const link = new RealLink('AB', [a, b], 1);
    link.placeCustomCoM({ x: 4, y: 3 });
    return { link, a, b };
  }

  /**
   * What MechanismService does at the end of every update: resolve the point
   * against its anchor and write it back. Without this the link's own CoM is the
   * one from before the move, and `captureComOffset` -- which measures from
   * wherever the CoM currently is -- would capture a stale point. Every move
   * below ends here, because in the app every move does.
   */
  function settle(link: RealLink): void {
    const placed = link.customCoMFromOffset();
    if (placed) link.CoM = placed;
  }

  /** Slide the whole link by (dx, dy), as dragging its body would. */
  function shift(link: RealLink, dx: number, dy: number): void {
    link.joints.forEach((joint) => {
      joint.x += dx;
      joint.y += dy;
    });
    settle(link);
  }

  /** Turn the link about joint A, which leaves A itself where it is. */
  function turnAboutA(link: RealLink, degrees: number): void {
    const [pivot] = link.joints;
    const angle = (degrees * Math.PI) / 180;
    const origin = new Coord(pivot.x, pivot.y);
    link.joints.forEach((joint) => {
      const dx = joint.x - origin.x;
      const dy = joint.y - origin.y;
      joint.x = origin.x + dx * Math.cos(angle) - dy * Math.sin(angle);
      joint.y = origin.y + dx * Math.sin(angle) + dy * Math.cos(angle);
    });
    settle(link);
  }

  // The object scale is process-wide static state shared with every other spec
  // file in the worker, so pin it for the file and put it back.
  let previousObjectScale: number;
  beforeEach(() => {
    previousObjectScale = SettingsService.objectScale;
    SettingsService._objectScale.next(1);
  });
  afterEach(() => {
    SettingsService._objectScale.next(previousObjectScale);
  });

  describe('what a placed center of mass is held against', () => {
    it('rides the link when held against the link, which is the standing default', () => {
      const { link } = bar();
      expect(link.comAnchor).toBe('centroid');

      shift(link, 5, 2);
      const moved = link.customCoMFromOffset()!;
      expect(moved.x).toBeCloseTo(9, 6);
      expect(moved.y).toBeCloseTo(5, 6);

      // And turns with it: the point is a mark on the body.
      const { link: second } = bar();
      turnAboutA(second, 90);
      const turned = second.customCoMFromOffset()!;
      expect(turned.x).toBeCloseTo(-3, 6);
      expect(turned.y).toBeCloseTo(4, 6);
    });

    it('stays on the drawing when held against the grid', () => {
      const { link } = bar();
      link.comAnchor = 'grid';
      link.captureComOffset();

      shift(link, 5, 2);
      const afterDrag = link.customCoMFromOffset()!;
      expect(afterDrag.x).toBeCloseTo(4, 6);
      expect(afterDrag.y).toBeCloseTo(3, 6);

      turnAboutA(link, 90);
      const afterTurn = link.customCoMFromOffset()!;
      expect(afterTurn.x).toBeCloseTo(4, 6);
      expect(afterTurn.y).toBeCloseTo(3, 6);
    });

    it('follows one pin, and only that pin, when held against a joint', () => {
      const { link, a, b } = bar();
      link.comAnchor = { joint: 'A' };
      link.captureComOffset();

      // The far pin moving is not that pin moving.
      b.x = 40;
      settle(link);
      const afterFarPin = link.customCoMFromOffset()!;
      expect(afterFarPin.x).toBeCloseTo(4, 6);
      expect(afterFarPin.y).toBeCloseTo(3, 6);

      // Turning about A does not move A, so it does not move the point either.
      turnAboutA(link, 90);
      const afterTurn = link.customCoMFromOffset()!;
      expect(afterTurn.x).toBeCloseTo(4, 6);
      expect(afterTurn.y).toBeCloseTo(3, 6);

      // Moving A carries it, keeping the same offset from the pin.
      a.x += 1;
      a.y -= 2;
      settle(link);
      const afterPin = link.customCoMFromOffset()!;
      expect(afterPin.x).toBeCloseTo(5, 6);
      expect(afterPin.y).toBeCloseTo(1, 6);
    });

    it('re-describes the point where it is rather than moving it, on switching anchor', () => {
      const { link } = bar();
      shift(link, 5, 2);
      const before = link.customCoMFromOffset()!;

      link.comAnchor = 'grid';
      link.captureComOffset();
      const after = link.customCoMFromOffset()!;

      expect(after.x).toBeCloseTo(before.x, 6);
      expect(after.y).toBeCloseTo(before.y, 6);
    });

    it('hands the point back to the link when its pin leaves', () => {
      const { link } = bar();
      link.comAnchor = { joint: 'B' };
      link.captureComOffset();

      // B is deleted or merged away. The point is still where it was put, so it
      // stays there and goes back to riding the link -- not to a pin that is no
      // longer on it, and not to wherever the missing pin last was.
      link.joints = link.joints.filter((joint) => joint.id !== 'B');
      settle(link);
      const rescued = link.customCoMFromOffset()!;
      expect(rescued.x).toBeCloseTo(4, 6);
      expect(rescued.y).toBeCloseTo(3, 6);
      expect(link.comAnchor).toBe('centroid');
    });
  });
});
