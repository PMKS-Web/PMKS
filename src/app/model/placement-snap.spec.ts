import { Coord } from './coord';
import { placementBearing, resolveCreationPlacement } from './placement-snap';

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
      wanted: new Coord(4, 103),
      references: [jointA, { x: 200, y: 100 }],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(bothAxes.point.x).toBe(0);
    expect(bothAxes.point.y).toBe(100);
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
      wanted: new Coord(52, 41),
      references: [],
      tolerance: 8,
      alignAllowed: true,
      snapSuspended: false,
    });
    expect(res.point.x).toBe(50);
    expect(res.point.y).toBe(40);
    expect(res.guides).toEqual([]);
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
