import { Coord } from './coord';
import {
  jointBearingSnap,
  placementBearing,
  resolveCreationPlacement,
  resolveForceHead,
} from './placement-snap';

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

describe('resolveCreationPlacement', () => {
  const jointA = { x: 0, y: 0 };
  const jointB = { x: 0, y: 100 };

  it('snaps horizontally and vertically to existing joints and returns matching guides', () => {
    const horizontal = resolveCreationPlacement({
      start: new Coord(jointB.x, jointB.y),
      wanted: new Coord(120, 103),
      references: [jointA, jointB],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(horizontal.point.x).toBe(120);
    expect(horizontal.point.y).toBe(100);
    expect(horizontal.guides).toEqual([{ x1: 120, y1: 100, x2: 0, y2: 100 }]);

    const bothAxes = resolveCreationPlacement({
      start: new Coord(jointB.x, jointB.y),
      wanted: new Coord(204, 3),
      references: [jointA, { x: 200, y: 100 }],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(bothAxes.point.x).toBe(200);
    expect(bothAxes.point.y).toBe(0);
    expect(bothAxes.guides).toHaveLength(2);
  });

  it('aligns to the unplaced start point when creating from bare grid or a link', () => {
    const res = resolveCreationPlacement({
      start: new Coord(50, 40),
      wanted: new Coord(180, 43),
      references: [jointA],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(res.point.x).toBe(180);
    expect(res.point.y).toBe(40);
    expect(res.guides).toEqual([{ x1: 180, y1: 40, x2: 50, y2: 40 }]);
  });

  it('drops zero-length guides when the cursor sits directly on the start point', () => {
    const res = resolveCreationPlacement({
      start: new Coord(50, 40),
      wanted: new Coord(50, 40),
      references: [],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(res.point.x).toBe(50);
    expect(res.point.y).toBe(40);
    expect(res.guides).toEqual([]);
  });

  it('keeps the closer single-axis alignment instead of collapsing a short move onto start', () => {
    const closerToLevel = resolveCreationPlacement({
      start: new Coord(50, 40),
      wanted: new Coord(57, 42),
      references: [],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(closerToLevel.point).toEqual(new Coord(57, 40));
    expect(closerToLevel.guides).toEqual([{ x1: 57, y1: 40, x2: 50, y2: 40 }]);

    const closerToPlumb = resolveCreationPlacement({
      start: new Coord(50, 40),
      wanted: new Coord(52, 47),
      references: [],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(closerToPlumb.point).toEqual(new Coord(50, 47));
    expect(closerToPlumb.guides).toEqual([{ x1: 50, y1: 47, x2: 50, y2: 40 }]);

    const diagonal = resolveCreationPlacement({
      start: new Coord(50, 40),
      wanted: new Coord(57, 47),
      references: [],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(Math.hypot(diagonal.point.x - 50, diagonal.point.y - 40)).toBeGreaterThan(1e-6);
    expect(diagonal.guides).toHaveLength(1);
  });

  it('gives merge targets precedence and clears guides', () => {
    const res = resolveCreationPlacement({
      start: new Coord(0, 100),
      wanted: new Coord(203, 102),
      mergeTarget: { x: 200, y: 105 },
      references: [jointA, jointB],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(res.point.x).toBe(200);
    expect(res.point.y).toBe(105);
    expect(res.guides).toEqual([]);
  });

  it('bypasses alignment guides and keeps 15-degree bearing when Option is held', () => {
    const res = resolveCreationPlacement({
      start: new Coord(0, 100),
      wanted: new Coord(100, 104),
      references: [jointA, jointB],
      tolerance: 8,
      alignAllowed: false,
      snapSuspended: true,
    });
    expect(res.guides).toEqual([]);
    const expected = placementBearing(new Coord(0, 100), new Coord(100, 104), true);
    expect(res.point.x).toBeCloseTo(expected.x, 8);
    expect(res.point.y).toBeCloseTo(expected.y, 8);
  });

  it('leaves the wanted point untouched with no guides when alignment snap is disabled', () => {
    const wanted = new Coord(120, 103);
    const res = resolveCreationPlacement({
      start: new Coord(0, 100),
      wanted,
      references: [jointA, jointB],
      tolerance: 8,
      alignAllowed: false,
      snapSuspended: false,
    });
    expect(res.point).toBe(wanted);
    expect(res.guides).toEqual([]);
  });
});

describe('jointBearingSnap', () => {
  const degreesFrom = (from: Coord, to: Coord) =>
    (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;

  it('leaves a joint on no bar where the cursor is', () => {
    const wanted = new Coord(3, 4);
    expect(jointBearingSnap(wanted, [])).toBe(wanted);
  });

  it('squares a bar end to 15° from its partner, keeping the cursor’s distance', () => {
    const partner = new Coord(1, 1);
    const wanted = new Coord(1 + 10 * Math.cos(0.4), 1 + 10 * Math.sin(0.4));
    const snapped = jointBearingSnap(wanted, [partner]);
    expect(degreesFrom(partner, snapped)).toBeCloseTo(
      Math.round(degreesFrom(partner, wanted) / 15) * 15,
      8
    );
    expect(Math.hypot(snapped.x - partner.x, snapped.y - partner.y)).toBeCloseTo(10, 8);
  });

  it('takes the bar needing the smallest nudge when the joint is on several', () => {
    const far = new Coord(-10, 0.3); // the cursor is 1.7° below level from it
    const near = new Coord(0, -5); // the cursor is 0.06° off straight up from it
    const wanted = new Coord(0.005, 0);
    const snapped = jointBearingSnap(wanted, [far, near]);
    expect(degreesFrom(near, snapped)).toBeCloseTo(90, 8);
  });
});

describe('resolveForceHead', () => {
  const anchor = new Coord(1, 1);
  const base = { anchor, tolerance: 0.1, overshoot: 0.5, alignAllowed: true, snapSuspended: false };
  const degrees = (p: Coord) => (Math.atan2(p.y - anchor.y, p.x - anchor.x) * 180) / Math.PI;

  it('squares a nearly level arrow and runs its guide past both ends', () => {
    const { point, guides } = resolveForceHead({ ...base, wanted: new Coord(3, 1.05) });
    expect(point.x).toBeCloseTo(3);
    expect(point.y).toBeCloseTo(1);
    expect(guides.length).toBe(1);
    expect(guides[0].x1).toBeCloseTo(0.5);
    expect(guides[0].x2).toBeCloseTo(3.5);
    expect(guides[0].y1).toBeCloseTo(1);
    expect(guides[0].y2).toBeCloseTo(1);
  });

  it('squares a nearly plumb arrow, pointing down as well as up', () => {
    const { point, guides } = resolveForceHead({ ...base, wanted: new Coord(0.96, -2) });
    expect(point.x).toBeCloseTo(1);
    expect(point.y).toBeCloseTo(-2);
    expect(guides[0].y2).toBeCloseTo(-2.5);
  });

  it('leaves a clearly slanted arrow where the cursor puts it', () => {
    const wanted = new Coord(2.3, 1.9);
    const { point, guides } = resolveForceHead({ ...base, wanted });
    expect(point).toEqual(wanted);
    expect(guides).toEqual([]);
  });

  it('does not square against other joints: the tolerance is about its own anchor', () => {
    const wanted = new Coord(3, 1.5);
    expect(resolveForceHead({ ...base, wanted }).point).toEqual(wanted);
  });

  it('stays exact when Snap to Alignment is off', () => {
    const wanted = new Coord(3, 1.05);
    const result = resolveForceHead({ ...base, alignAllowed: false, wanted });
    expect(result.point).toEqual(wanted);
    expect(result.guides).toEqual([]);
  });

  it('steps in fifteen degrees with Option, keeping the length, and draws no guide', () => {
    const wanted = new Coord(1 + 2 * Math.cos(0.7), 1 + 2 * Math.sin(0.7));
    const { point, guides } = resolveForceHead({
      ...base,
      alignAllowed: false,
      snapSuspended: true,
      wanted,
    });
    expect(degrees(point)).toBeCloseTo(45);
    expect(Math.hypot(point.x - 1, point.y - 1)).toBeCloseTo(2);
    expect(guides).toEqual([]);
  });

  it('leaves an arrow with no length alone', () => {
    expect(resolveForceHead({ ...base, wanted: new Coord(1, 1) }).guides).toEqual([]);
  });
});
