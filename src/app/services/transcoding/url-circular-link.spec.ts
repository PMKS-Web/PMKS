import { RealLink } from '../../model/link';
import {
  crankBar,
  decodeDrawing as decode,
  encodeDrawing,
  restamp,
  urlBody,
} from '../../../test-utils/url-round-trip';
import { StringTranscoder } from './string-transcoder';

/**
 * Whether a link is drawn as a disc rides in the link record's leading
 * character, alongside root-ness and the two auto/custom mass flags. There is
 * nowhere behind it to append to -- the record's tail is a variable-length list
 * of joint ids -- so the flag had to go into the one slot that is fixed width.
 *
 * The compatibility claim, and the reason it is worth stating in bytes: the
 * eight legacy characters keep their exact meanings, and the eight new ones are
 * reached only by a link someone actually asked to draw round. A drawing with
 * no circular link in it therefore encodes to the same bytes it always did.
 */

function encode(round: boolean): string {
  const drawing = crankBar();
  drawing.bar.isCircle = round;
  return encodeDrawing(drawing);
}

describe('a circular link in the URL', () => {
  it('round-trips the choice', () => {
    const opened = decode(encode(true));
    const crank = opened.links.find((link) => link.id === 'AB') as RealLink;

    expect(crank.isCircle).toBe(true);
  });

  it('leaves a drawing of ordinary bars byte-for-byte as it was', () => {
    // One character differs between the two spellings, and it is the link
    // record's first -- so nothing about the format moved.
    const barUrl = encode(false);
    const discUrl = encode(true);
    // Compared as bodies, not as whole URLs: the digest at the end is a
    // function of everything before it, so one changed character in the
    // mechanism changes six more in the digest and this would be counting
    // those instead of the one it is about.
    const asBar = urlBody(barUrl);
    const asDisc = urlBody(discUrl);

    expect(asBar.length).toBe(asDisc.length);
    const at = [...asBar].findIndex((char, i) => char !== asDisc[i]);
    expect([...asBar].filter((char, i) => char !== asDisc[i]).length).toBe(1);
    // 'A' is root with both mass properties following the shape; '1' is that
    // same link, drawn round. The pairing is the table's, not this test's.
    expect(asBar[at]).toBe('A');
    expect(asDisc[at]).toBe('1');
    expect(decode(barUrl).links.every((link) => !(link as RealLink).isCircle)).toBe(true);
  });

  it('refuses a link flag character it does not know', () => {
    // Fail closed, as the format already did: a record from some future
    // spelling must reject the URL rather than decode as a link nobody drew.
    const decoder = new StringTranscoder();
    const unknown = restamp(encode(true), (body) => body.replace('1R', '$R'));
    expect(() => decoder.decodeURL(unknown)).toThrow();
  });
});
