import { minimalPanToReveal } from './phone-framing';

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
