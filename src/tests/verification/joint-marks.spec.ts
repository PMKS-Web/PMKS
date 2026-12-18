import {
  CYLINDER,
  cylinderArrowPaths,
  GROUND_STROKE,
  MARK,
  railGeometry,
  slideMarkFit,
  schematicDriveHeads,
  slideMarkPath,
  slotHalfLength,
  straightArrowPaths,
  motorBodyAt,
  motorBodyPath,
} from '../../app/model/joint-marks';
import { cylinderHeadHalf } from '../../app/model/cylinder';

// The geometric rules the marks keep, whatever their design numbers are: a
// slot holds its block, hatching stays on its rail, a mark fits its host, and
// a placed motor case is the same shape moved. The design numbers themselves
// are the design package's, and the gallery and e2e screenshots show them.
const R = 10;

/** Every number in a path string, in order. */
function numbers(path: string): number[] {
  return (path.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
}

describe('the mark system', () => {
  it('never lets the slot be shorter than the block inside it', () => {
    // A block hanging out past the end of its own guide reads as an escape, so
    // the floor wins on a short carrier even though it then reaches nearer the
    // defining joints than 1.8R.
    expect(slotHalfLength(R, 100)).toBe(MARK.blockAlongHalf * R);
    expect(slotHalfLength(R, 10)).toBe(MARK.blockAlongHalf * R);
  });

  it('overlaps every tick into the rail without piercing it', () => {
    // A round cap is centered on its own point, so where the tick's line ends is
    // not where its ink does. Rooted on the rail's centerline it hung half the
    // hatch's width over the block's side and read as piercing its own rail;
    // held far enough out to be tangent to the edge it read as floating clear.
    // Ground.svg does neither -- its hatch starts on the far edge of the
    // baseline and its cap reaches back past the middle.
    const { ticks } = railGeometry(R, 96);
    const outer = MARK.railOffset * R + (GROUND_STROKE.rail * R) / 2;
    const inner = MARK.railOffset * R - (GROUND_STROKE.rail * R) / 2;
    const capReach = (GROUND_STROKE.hatch * R) / 2;

    for (const tick of ticks) {
      const reaches = Math.abs(tick.y1) - capReach;
      expect(reaches).toBeLessThan(outer);
      expect(reaches).toBeGreaterThan(inner);
    }
  });

  it('keeps the whole hatch inside the length the rail runs', () => {
    // The tick roots moved outward along their own 45 degrees, which moves them
    // along the rail as well -- so a first tick placed the old way now hangs
    // its tip off the end of the line it is hatching.
    const { ticks } = railGeometry(R, 96);

    for (const tick of ticks) {
      expect(Math.min(tick.x1, tick.x2)).toBeGreaterThanOrEqual(-96);
      expect(Math.max(tick.x1, tick.x2)).toBeLessThanOrEqual(96);
    }
  });

  it('leans every tick the same way, whatever the rail length', () => {
    // Hatching says "the world is on this side", and the world does not rotate
    // -- so no tick may depend on anything that varies per frame.
    const ticks = [...railGeometry(R, 40).ticks, ...railGeometry(R, 200).ticks];
    const lean = (tick: (typeof ticks)[number]) => [
      tick.x2 - tick.x1,
      Math.abs(tick.y2) - Math.abs(tick.y1),
    ];
    for (const tick of ticks) {
      const [along, across] = lean(tick);
      expect(along).toBeCloseTo(lean(ticks[0])[0], 9);
      expect(across).toBeCloseTo(lean(ticks[0])[1], 9);
    }
  });
});

describe("the slide's mark", () => {
  /**
   * How far the pen reaches each way. A rounded rectangle is drawn from H and V
   * as well as M, L and A, so its corners would otherwise be read as its
   * extremes.
   */
  function halves(path: string): { along: number; across: number } {
    let x = 0;
    let y = 0;
    let along = 0;
    let across = 0;
    for (const [, command, body] of path.matchAll(/([MLHVAZ])([^MLHVAZ]*)/g)) {
      const values = numbers(body);
      if (command === 'M' || command === 'L') [x, y] = values;
      else if (command === 'H') [x] = values;
      else if (command === 'V') [y] = values;
      else if (command === 'A') [x, y] = values.slice(-2);
      along = Math.max(along, Math.abs(x));
      across = Math.max(across, Math.abs(y));
    }
    return { along, across };
  }

  it('is drawn at full size on any block with room for it', () => {
    expect(slideMarkFit(R, MARK.blockAlongHalf * R)).toBe(1);
    // A full-size piston head is that same block, so a normal ram is untouched.
    expect(slideMarkFit(R, cylinderHeadHalf(40 * R, R))).toBe(1);
    expect(slideMarkPath(R, MARK.blockAlongHalf * R)).toBe(slideMarkPath(R));
  });

  it('shrinks with a piston head that has, keeping black at both ends', () => {
    // The shortest head there is: a square of CYLINDER.headAlongHalfMin.
    const head = cylinderHeadHalf(0.2 * R, R);
    expect(head).toBeCloseTo(CYLINDER.headAlongHalfMin * R, 9);

    const { along, across } = halves(slideMarkPath(R, head));
    expect(along).toBeLessThan(head);
    // The margin the clamp exists to keep: a visible band of block at each end,
    // wider than the mark's own corner radius rather than a dark rim.
    expect(head - along).toBeGreaterThan(MARK.slideCorner * R);
    // Proportions hold: the whole mark scales, so it never turns into a square.
    expect(along / across).toBeCloseTo(MARK.slideAlongHalf / MARK.slideAcrossHalf, 9);
    // And it never reaches the head's own half-height either.
    expect(across).toBeLessThan(MARK.blockAcrossHalf * R);

    // Nor, on any barrel, past the share of its block the rule allows.
    for (const barrel of [0.2, 1, 2, 4, 8, 40]) {
      const host = cylinderHeadHalf(barrel * R, R);
      expect(halves(slideMarkPath(R, host)).along).toBeLessThanOrEqual(
        MARK.slideHostShare * host + 1e-9
      );
    }
  });
});

describe('the cylinder skin (§2.7)', () => {
  /** A head on a barrel with room for the whole block, which is the usual case. */
  const FULL_HEAD = cylinderHeadHalf(40 * R, R);

  it('grows the head back to full size the moment the barrel has room', () => {
    // The head is a function of the barrel only because it has to fit inside it
    // at full retraction. Anywhere above that it is the block, unchanged.
    expect(cylinderHeadHalf(40 * R, R)).toBeCloseTo(MARK.blockAlongHalf * R, 9);
    // Halfway down it follows the barrel...
    expect(cylinderHeadHalf(4 * R, R)).toBeCloseTo(2 * R, 9);
    // ...and stops when it would be shorter than it is wide.
    expect(cylinderHeadHalf(0.2 * R, R)).toBeCloseTo(MARK.blockAcrossHalf * R, 9);
  });

  it('emphasises the set-off arrow without breaking out of the head', () => {
    // §4.2b: two matched arrows say only "this translates"; the emphasised one
    // is what says which way it goes first. Same rule as the unskinned mark.
    const [forward, backward] = cylinderArrowPaths(R, FULL_HEAD, 1);
    expect(forward.emphasised).toBe(true);
    expect(backward.emphasised).toBe(false);
    // The grown tip still lands inside the head, where white is guaranteed.
    expect(numbers(forward.head)[0]).toBeLessThanOrEqual(FULL_HEAD);

    // With no known direction the two stay matched.
    const neutral = cylinderArrowPaths(R, FULL_HEAD);
    expect(neutral.every((arrow) => !arrow.emphasised)).toBe(true);
    expect(neutral[0].line.x2).toBeCloseTo(-neutral[1].line.x2, 9);
  });
});

// The shaft was the one dimension of a driven mark measured in screen pixels,
// so the arrowheads grew and shrank with the zoom while the shafts did not.
describe('the driven arrows’ shaft', () => {
  it('scales with R exactly, so the proportions hold at any size', () => {
    const small = straightArrowPaths(R / 4, 1);
    const large = straightArrowPaths(R * 4, 1);
    const ratio = (arrow: { width: number; head: string }) =>
      arrow.width / Math.abs(numbers(arrow.head)[0]);
    for (let i = 0; i < small.length; i++) {
      expect(large[i].width / small[i].width).toBeCloseTo(16, 9);
      // Against the arrowhead it sits under, which is the proportion that was
      // drifting: one ratio, at every size.
      expect(ratio(large[i])).toBeCloseTo(ratio(small[i]), 9);
    }
  });
});

describe('the motor case in world coordinates', () => {
  /** Where the path's first move lands. */
  const start = (path: string) =>
    (path.match(/M\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)/) ?? []).slice(1).map(Number);
  const origin = { x: 0, y: 0 };

  it('places the same shape, turned and moved', () => {
    // Unrotated at the origin it is the local path, expanded but congruent:
    // same extent, so nothing has been sheared or scaled on the way.
    const extent = (path: string) =>
      Math.max(...(path.match(/-?\d*\.?\d+/g) ?? []).map(Number).map(Math.abs));
    expect(extent(motorBodyAt(R, origin, 0))).toBeCloseTo(extent(motorBodyPath(R)), 6);
  });

  it('turns the case with the body it is bolted to', () => {
    // A quarter turn takes the case's far edge from +x to +y.
    const turned = start(motorBodyAt(R, origin, Math.PI / 2));
    const flat = start(motorBodyAt(R, origin, 0));
    expect(turned[0]).toBeCloseTo(-flat[1], 6);
    expect(turned[1]).toBeCloseTo(flat[0], 6);
  });

  it('moves the case to the joint it belongs to', () => {
    const here = start(motorBodyAt(R, { x: 100, y: -40 }, 0));
    const there = start(motorBodyAt(R, origin, 0));
    expect(here[0]).toBeCloseTo(there[0] + 100, 6);
    expect(here[1]).toBeCloseTo(there[1] - 40, 6);
  });
});

describe('the schematic marks', () => {
  const xs = (path: string): number[] => numbers(path).filter((_, i) => i % 2 === 0);

  it('flanks the joint with two heads that stay clear of its mark and inside its block', () => {
    const [forward, backward] = schematicDriveHeads(R, 1);
    const f = xs(forward.head);
    const b = xs(backward.head);
    expect(Math.min(...f)).toBeGreaterThanOrEqual(MARK.slideAlongHalf * R);
    expect(Math.max(...b)).toBeLessThanOrEqual(-MARK.slideAlongHalf * R);
    expect(Math.max(...f)).toBeLessThan(MARK.blockAlongHalf * R);
    expect(Math.min(...b)).toBeGreaterThan(-MARK.blockAlongHalf * R);
  });

  it('emphasises the way it sets off, and draws both alike when that is unknown', () => {
    const length = (head: string) => Math.max(...xs(head)) - Math.min(...xs(head));
    const [forward, backward] = schematicDriveHeads(R, -1);
    expect(backward.emphasised).toBe(true);
    expect(forward.emphasised).toBe(false);
    const [a, b] = schematicDriveHeads(R);
    expect(length(a.head)).toBeCloseTo(length(b.head), 9);
  });
});
