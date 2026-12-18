import { Coord } from '../../model/coord';
import { RealJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { Force } from '../../model/force';
import {
  crankBar,
  decodeDrawing as decode,
  encodeDrawing,
  restamp,
  urlBody as body,
} from '../../../test-utils/url-round-trip';
import { MODEL_SCALE } from '../../model/render-scale';

/**
 * Lock marks ride the URL in a trailing optional section — type-tagged ids,
 * written only when something is locked. That placement is the whole
 * compatibility story: the joint flag character is full (six flags exactly
 * fill one base-64 character), so the marks could not become a seventh flag
 * without re-cutting every shared URL, and a section no legacy URL has is the
 * extension pattern this format already used for slots and drive speeds.
 */

const S = MODEL_SCALE;

function source(locks: { joint?: boolean; link?: boolean; force?: boolean } = {}) {
  const drawing = crankBar();
  const { a, b, bar } = drawing;
  const force = new Force('F1', bar, new Coord(1 * S, 0), new Coord(1 * S, 1 * S));
  bar.forces.push(force);

  a.locked = locks.joint ?? false;
  // "Locking a link" is a shortcut that marks each of its joints — the URL
  // carries the joint marks it leaves behind.
  if (locks.link) {
    a.locked = true;
    b.locked = true;
  }
  force.locked = locks.force ?? false;
  return { ...drawing, forces: [force] };
}

function encode(locks: Parameters<typeof source>[0] = {}): string {
  return encodeDrawing(source(locks));
}

describe('lock marks in the URL', () => {
  it('round-trips locked joints and a locked force', () => {
    const opened = decode(encode({ link: true, force: true }));

    expect((opened.joints.find((j) => j.id === 'A') as RealJoint).locked).toBe(true);
    expect((opened.joints.find((j) => j.id === 'B') as RealJoint).locked).toBe(true);
    expect(opened.forces.find((f) => f.id === 'F1')!.locked).toBe(true);

    const partial = decode(encode({ joint: true }));
    expect((partial.joints.find((j) => j.id === 'A') as RealJoint).locked).toBe(true);
    expect((partial.joints.find((j) => j.id === 'B') as RealJoint).locked).toBe(false);
  });

  it('writes nothing at all when nothing is locked', () => {
    // The compatibility claim, stated as bytes: a locked URL is the unlocked
    // URL plus one trailing section. Every URL shared before locks existed IS
    // the unlocked spelling, so it decodes exactly as it always did.
    expect(body(encode({ joint: true }))).toBe(body(encode()) + '.JA');
    expect(body(encode({ link: true, force: true }))).toBe(body(encode()) + '.JA,JB,FF1');
  });

  it("honors an 'L' reference from the earlier spelling by marking the link's joints", () => {
    // Locks briefly encoded as link references. The decoder keeps reading
    // them — as the shortcut they always were — so any URL shared during
    // that window still opens held.
    const opened = decode(restamp(encode(), (unlocked) => unlocked + '.LAB'));

    expect((opened.joints.find((j) => j.id === 'A') as RealJoint).locked).toBe(true);
    expect((opened.joints.find((j) => j.id === 'B') as RealJoint).locked).toBe(true);
  });

  it('refuses a lock reference to an object the URL does not contain', () => {
    // Re-stamped after the edit, so what reaches the decoder is a URL that
    // passes both of its checks and is still wrong. Corrupting one and leaving
    // the checks stale would be testing the checksum, which has its own tests
    // and its own message.
    const tampered = restamp(encode({ joint: true }), (body) => body.replace('.JA', '.JZ'));

    expect(() => decode(tampered)).toThrowError(/locks an object/);
  });
});

/**
 * A bar's hold on its length or its angle shares the trailing section, tagged
 * 'H', for the same reason the locks live there: absent means "no hold", so a
 * drawing with no holds is the URL it always was.
 */
describe('a held length or angle in the URL', () => {
  function held(hold: 'length' | 'angle' | undefined): string {
    const drawing = source();
    drawing.bar.hold = hold;
    return encodeDrawing(drawing);
  }

  it('round-trips a held length and a held angle', () => {
    expect((decode(held('length')).links[0] as RealLink).hold).toBe('length');
    expect((decode(held('angle')).links[0] as RealLink).hold).toBe('angle');
    expect((decode(held(undefined)).links[0] as RealLink).hold).toBeUndefined();
  });

  it('is one trailing entry, and nothing at all without a hold', () => {
    expect(body(held(undefined))).toBe(body(encode()));
    expect(body(held('length'))).toBe(body(encode()) + '.HlAB');
    expect(body(held('angle'))).toBe(body(encode()) + '.HaAB');
  });

  it('refuses a hold on a bar the URL does not contain, or on neither value', () => {
    const edited = (from: string, to: string) =>
      restamp(held('length'), (body) => body.replace(from, to));
    expect(() => decode(edited('.HlAB', '.HlAZ'))).toThrowError(/holds a length/);
    expect(() => decode(edited('.HlAB', '.HxAB'))).toThrowError(/holds a length/);
  });
});
