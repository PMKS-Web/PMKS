import {
  arrowPath,
  arrowSampleIndices,
  ARROW_CAP,
  buildVectorTrace,
  easedRatio,
  REFERENCE_ARROW_FRACTION,
  sizedArrow,
  PATH_ARROW_COUNT,
  planar,
} from './vector-trace';

/**
 * What a vector trace has to get right is the one thing a graph cannot help
 * with: size. Velocity, acceleration and force have three different units and
 * none of them is a length, so an arrow drawn in model units is either a dot
 * or a mile. Everything below is about the arithmetic that picks a size.
 */
describe('vector traces', () => {
  const straight = (index: number) => ({ x: index, y: 0 });

  describe('how many arrows, and where', () => {
    it('spaces them across the cycle and lands on both ends', () => {
      const indices = arrowSampleIndices(360);
      expect(indices.length).toBe(PATH_ARROW_COUNT);
      expect(indices[0]).toBe(0);
      expect(indices[indices.length - 1]).toBe(359);
    });

    it('never asks for more arrows than there are samples', () => {
      expect(arrowSampleIndices(5)).toEqual([0, 1, 2, 3, 4]);
      expect(arrowSampleIndices(1)).toEqual([0]);
      expect(arrowSampleIndices(0)).toEqual([]);
    });
  });

  it('thins short strokes by distance while retaining the opposing return vectors', () => {
    const count = (span: number, reverse = false) => {
      const trace = buildVectorTrace(
        360,
        (i) => ({ x: Math.sin((i * Math.PI) / 180) * span, y: 0 }),
        (i) => ({ x: reverse ? Math.cos((i * Math.PI) / 180) : 1, y: 0 }),
        100
      )!;
      return (trace.d.match(/M /g) ?? []).length / 3;
    };
    expect(count(0.5)).toBe(1);
    expect(count(0.5, true)).toBe(2);
    expect(count(50)).toBeGreaterThan(count(5));
  });

  describe('scale', () => {
    // The whole reason this module exists: the same drawing has to carry a
    // velocity of 12 in/s and an acceleration of 900 in/s^2 without one of
    // them leaving the screen.
    const shafts = (d: string) =>
      d
        .split('M ')
        .filter(Boolean)
        .filter((_, i) => i % 3 === 0)
        .map((piece) => {
          const [x0, y0, , x1, y1] = piece.trim().split(' ').map(Number);
          return Math.hypot(x1 - x0, y1 - y0);
        });

    it('draws a steady quantity at the reference fraction of the machine', () => {
      const trace = buildVectorTrace(4, straight, () => ({ x: 3, y: 0 }), 100)!;
      expect(trace.largest).toBe(3);
      expect(trace.sizing.reference).toBe(3);
      expect(trace.sizing.length).toBeCloseTo(100 * REFERENCE_ARROW_FRACTION, 6);
    });

    it('normalizes each quantity against its own cycle', () => {
      const slow = buildVectorTrace(4, straight, straight, 100)!;
      const fast = buildVectorTrace(4, straight, (index) => ({ x: index * 1000, y: 0 }), 100)!;
      // A thousand times the numbers, the same arrows on the drawing.
      expect(shafts(fast.d)).toEqual(shafts(slow.d));
    });

    // A rocker-driven crank passes a dead point where its velocity spikes.
    // Scaled against that one instant, the rest of the cycle was dots.
    it('keeps one spike from shrinking the rest of the cycle to dots', () => {
      const samples = 360;
      const spiky = buildVectorTrace(
        samples,
        (i) => ({ x: Math.cos((i * Math.PI) / 180) * 50, y: Math.sin((i * Math.PI) / 180) * 50 }),
        (i) => ({ x: i === 90 ? 40 : 1, y: 0 }),
        100
      )!;
      const lengths = shafts(spiky.d);
      const longest = Math.max(...lengths);
      const typical = lengths.filter((length) => length < longest)[0];
      expect(typical).toBeCloseTo(100 * REFERENCE_ARROW_FRACTION, 6);
      expect(longest).toBeLessThanOrEqual(100 * REFERENCE_ARROW_FRACTION * ARROW_CAP + 1e-9);
    });

    it('eases past the reference without a kink and never past the cap', () => {
      expect(easedRatio(0.5)).toBe(0.5);
      expect(easedRatio(1)).toBe(1);
      expect(easedRatio(1.0001) - 1).toBeCloseTo(0.0001, 6);
      expect(easedRatio(1000)).toBeLessThanOrEqual(ARROW_CAP);
      expect(easedRatio(3)).toBeGreaterThan(easedRatio(2));
    });

    it('marks an arrow drawn well short of its true length', () => {
      const sizing = { reference: 1, length: 10 };
      expect(sizedArrow(0, 0, { x: 1.1, y: 0 }, sizing)!.broken).toBe(false);
      const spike = sizedArrow(0, 0, { x: 30, y: 0 }, sizing)!;
      expect(spike.broken).toBe(true);
      // A shaft and two barbs, then two slashes across the shaft.
      expect(arrowPath([spike]).split('M').length - 1).toBe(5);
    });

    it('draws nothing for a quantity that is zero all cycle', () => {
      expect(buildVectorTrace(4, straight, () => ({ x: 0, y: 0 }), 100)).toBeUndefined();
    });

    it('draws nothing for a machine with no size to scale against', () => {
      expect(buildVectorTrace(4, straight, straight, 0)).toBeUndefined();
    });
  });

  describe('the path', () => {
    it('leaves out an arrow the solver could not answer for', () => {
      const trace = buildVectorTrace(
        4,
        straight,
        (index) => (index === 2 ? undefined : { x: index + 1, y: 0 }),
        1
      )!;
      // Three of the four samples carry an arrow, and each is a shaft and two
      // barbs -- three subpaths, so three moves.
      expect(trace.d.split('M').length - 1).toBe(9);
    });

    it('drops an arrow of no length rather than drawing a blot', () => {
      expect(arrowPath([{ x: 0, y: 0, dx: 0, dy: 0 }])).toBe('');
    });
  });

  describe('reading a solved sample', () => {
    it('takes the plane part and refuses a sample that did not solve', () => {
      expect(planar([3, 4, 5])).toEqual({ x: 3, y: 4 });
      expect(planar([Number.NaN, Number.NaN, Number.NaN])).toBeUndefined();
      expect(planar([])).toBeUndefined();
    });
  });
});
