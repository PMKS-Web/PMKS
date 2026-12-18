import { RealJoint } from '../../model/joint';
import {
  crankBar,
  decodeDrawing,
  encodeDrawing,
  stampUrl,
  urlBody,
} from '../../../test-utils/url-round-trip';

/**
 * A drawing can hold several mechanisms and each is driven at its own speed, so
 * the speed can no longer be one document-wide number.
 *
 * It rides on the driven joint, which is the only handle on a mechanism the URL
 * carries: mechanism names are derived from the geometry rather than saved, so
 * there is nothing else stable to key on. The half of this that matters most is
 * every URL written before it existed, which has to keep opening — and keep
 * opening at the speed it was shared at.
 */

function encode(driveSpeed: number): string {
  const drawing = crankBar();
  drawing.a.driveSpeed = driveSpeed;
  return encodeDrawing(drawing);
}

const drivenSpeed = (url: string) =>
  (decodeDrawing(url).joints.find((j) => j instanceof RealJoint && j.input) as RealJoint)
    .driveSpeed;

describe('a driven joint carries its own speed', () => {
  // The sign is the direction, so a negative speed has to survive too.
  for (const speed of [42.5, -17.25, 0]) {
    it(`round-trips a speed of ${speed}`, () => {
      expect(drivenSpeed(encode(speed))).toBeCloseTo(speed, 3);
    });
  }

  it('writes nothing for the document default, so a URL from before the speed opens at it', () => {
    // A pre-feature URL is the joint record without the speed token and the
    // empty slot placeholders in front of it. The default must encode to
    // exactly that, so every template and shared URL comes back byte-identical.
    const legacy = urlBody(encode(42.5)).replace(/,,,,[^.,]+\./, '.');

    expect(legacy).not.toBe(urlBody(encode(42.5)));
    expect(urlBody(encode(0))).toBe(legacy);
    expect(drivenSpeed(stampUrl(legacy))).toBe(0);
  });
});
