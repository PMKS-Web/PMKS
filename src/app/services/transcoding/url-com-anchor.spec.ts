import { ComAnchor, RealLink } from '../../model/link';
import { RevJoint } from '../../model/joint';
import {
  crankBar,
  decodeDrawing as decode,
  encodeDrawing,
  restamp,
  urlBody as body,
} from '../../../test-utils/url-round-trip';
import { StringTranscoder } from './string-transcoder';
import { MODEL_SCALE } from '../../model/render-scale';

/**
 * What a hand-placed center of mass is held against travels in the same
 * trailing section the lock marks use -- tagged references to objects the URL
 * already carries, which is exactly what these are. The 'C' tag is one no lock
 * uses, so the two share a list without either being able to read the other's
 * entries.
 *
 * As with locks, the section is written only when there is something to say,
 * so a drawing whose centers all ride their own links encodes to the bytes it
 * did before any of this existed.
 */

const S = MODEL_SCALE;

function source(anchor: ComAnchor | undefined) {
  const drawing = crankBar();
  if (anchor !== undefined) {
    drawing.bar.placeCustomCoM({ x: 0.5 * S, y: 0.25 * S });
    drawing.bar.comAnchor = anchor;
    drawing.bar.captureComOffset();
  }
  return drawing;
}

function encode(anchor: ComAnchor | undefined): string {
  return encodeDrawing(source(anchor));
}

describe('a center-of-mass anchor in the URL', () => {
  it('writes nothing when every center rides its own link', () => {
    // A hand-placed center held the way one always was records nothing: that
    // is the spelling every URL in circulation already has.
    expect(body(encode('centroid'))).not.toContain('.C');

    // The two that do record something record exactly one entry, and are
    // otherwise the same bytes -- so nothing about the format moved.
    expect(body(encode('grid'))).toBe(body(encode('centroid')) + '.CGAB');
    expect(body(encode({ joint: 'B' }))).toBe(body(encode('centroid')) + '.CJAB~B');
  });

  it('sits alongside lock marks without either reading the other', () => {
    const withBoth = source('grid');
    withBoth.a.locked = true;
    const encoded = encodeDrawing(withBoth);

    expect(body(encoded)).toContain('.JA,CGAB');
    const opened = decode(encoded);
    expect((opened.joints.find((joint) => joint.id === 'A') as RevJoint).locked).toBe(true);
    expect((opened.links[0] as RealLink).comAnchor).toBe('grid');
  });

  it('refuses an anchor on a pin the link does not hold', () => {
    // Fail closed, as the lock section does: a reference that does not resolve
    // would otherwise decode as a center quietly held against nothing.
    const decoder = new StringTranscoder();
    const edited = (anchor: ComAnchor, from: string, to: string) =>
      restamp(encode(anchor), (url) => url.replace(from, to));
    expect(() => decoder.decodeURL(edited({ joint: 'B' }, 'CJAB~B', 'CJAB~Z'))).toThrow();
    expect(() => decoder.decodeURL(edited('grid', 'CGAB', 'CGZZ'))).toThrow();
  });

  it('round-trips the anchor and holds the point through the first rebuild', () => {
    // The URL carries the coordinate and the anchor but not the offset between
    // them, and a non-centroid anchor with no offset reads exactly like one
    // whose pin has left the link -- so a decode that did not capture it put
    // the anchor quietly back to 'centroid' on the first update, losing the
    // one thing this section exists to carry.
    (['grid', { joint: 'B' }] as ComAnchor[]).forEach((anchor) => {
      const bar = decode(encode(anchor)).links[0] as RealLink;
      const placed = bar.customCoMFromOffset();

      expect(bar.comAnchor).toEqual(anchor);
      expect(placed?.x).toBeCloseTo(bar.CoM.x, 9);
      expect(placed?.y).toBeCloseTo(bar.CoM.y, 9);
    });
  });

  it('opens a hand-placed center from before anchors existed riding its link', () => {
    // Before anchors, a hand-placed center was the coordinate alone: the same
    // URL without its 'C' entry.
    const legacy = restamp(encode('grid'), (url) => url.replace('.CGAB', ''));
    const bar = decode(legacy).links[0] as RealLink;

    expect(bar.comAnchor).toBe('centroid');
    expect(bar.CoM.x).toBeCloseTo(0.5 * S, 6);
    expect(bar.CoM.y).toBeCloseTo(0.25 * S, 6);
  });
});
