import { Coord } from '../model/coord';
import {
  clippedMotionZoom,
  fullMotionBounds,
  isPointInFreeRect,
  minimalPanToReveal,
} from './phone-framing';

describe('minimalPanToReveal', () => {
  const free = { x: 0, y: 60, width: 390, height: 340 };

  it('returns null when the selected part is already comfortably visible', () => {
    expect(minimalPanToReveal({ x: 100, y: 120, width: 80, height: 60 }, free)).toBeNull();
  });

  it('pans upward just enough when the bottom sheet covers the part', () => {
    const delta = minimalPanToReveal({ x: 100, y: 380, width: 80, height: 60 }, free, 16);
    expect(delta).toEqual({ x: 0, y: 60 + 340 - 16 - 440 });
  });

  it('pans downward just enough when the top toolbar covers the part', () => {
    const delta = minimalPanToReveal({ x: 100, y: 40, width: 80, height: 40 }, free, 16);
    expect(delta).toEqual({ x: 0, y: 60 + 16 - 40 });
  });

  it('centers horizontally when a long link is wider than the viewport', () => {
    const delta = minimalPanToReveal({ x: 100, y: 150, width: 500, height: 40 }, free, 16);
    expect(delta?.x).toBe(195 - 350);
    expect(delta?.y).toBe(0);
  });
});

describe('clippedMotionZoom', () => {
  const free = { x: 0, y: 60, width: 390, height: 340 };
  const motion = { x: -5, y: -5, width: 20, height: 20 };

  it('returns null when the swept motion already fits inside the free canvas', () => {
    const shown = { x: 50, y: 100, width: 200, height: 200 };
    expect(clippedMotionZoom(motion, shown, free, 12, true, 0.86, (z) => z)).toBeNull();
  });

  it('returns a smaller target zoom when motion sweeps outside the free canvas', () => {
    const shown = { x: 50, y: 10, width: 320, height: 420 };
    const zoom = clippedMotionZoom(motion, shown, free, 20, true, 0.86, (z) => z);
    expect(zoom).not.toBeNull();
    expect(zoom!).toBeLessThan(20);
  });

  it('returns null when the fitted zoom would not meaningfully zoom out', () => {
    const shown = { x: 50, y: 50, width: 320, height: 360 };
    expect(clippedMotionZoom(motion, shown, free, 10, true, 0.86, (z) => z)).toBeNull();
  });
});

describe('fullMotionBounds and isPointInFreeRect', () => {
  it('computes padded viewport bounds across valid solved mechanisms', () => {
    const bounds = fullMotionBounds(
      [
        {
          isMechanismValid: () => true,
          joints: [[new Coord(-2, 3), new Coord(4, -5)]],
        },
        {
          isMechanismValid: () => false,
          joints: [[new Coord(999, 999)]],
        },
      ],
      2
    );
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeCloseTo(-3.3);
    expect(bounds!.y).toBeCloseTo(-4.3);
    expect(bounds!.width).toBeCloseTo(8.6);
    expect(bounds!.height).toBeCloseTo(10.6);
  });

  it('checks whether a model point projects inside the free rect with margin', () => {
    const canvas = { x: 0, y: 0, width: 390, height: 844 };
    const matrix = { a: 10, d: 10, e: 195, f: 200 };
    const free = { x: 0, y: 60, width: 390, height: 340 };
    expect(isPointInFreeRect(new Coord(0, 0), canvas, matrix, free, 48)).toBe(true);
    expect(isPointInFreeRect(new Coord(0, 20), canvas, matrix, free, 48)).toBe(false);
  });
});
