import { Coord } from './coord';
import { RevJoint } from './joint';
import { RealLink } from './link';
import { compoundAttachmentRefusal, linkAttachStartPoint } from './link-attachment';
import { MODEL_SCALE } from './render-scale';

const S = MODEL_SCALE;

describe('link-attachment', () => {
  it('anchors at the link CoM for a plain bar', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4 * S, 2 * S);
    const bar = new RealLink('AB', [a, b], 1, 1);

    const start = linkAttachStartPoint(bar);
    expect(start.x).toBeCloseTo(2 * S, 6);
    expect(start.y).toBeCloseTo(1 * S, 6);
  });

  it('anchors at the selected sub-link CoM on a welded compound link', () => {
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 4 * S, 0);
    const c = new RevJoint('C', 4 * S, 4 * S);
    const ab = new RealLink('AB', [a, b], 1, 1);
    const bc = new RealLink('BC', [b, c], 1, 1);
    const compound = new RealLink('ABC', [a, b, c], 2, 1);
    compound.subset = [ab, bc];
    compound.lastSelectedSublink = null;
    expect(compoundAttachmentRefusal(compound)).toBeDefined();

    compound.lastSelectedSublink = bc;
    expect(compoundAttachmentRefusal(compound)).toBeUndefined();
    const start = linkAttachStartPoint(compound);
    expect(start.x).toBeCloseTo(4 * S, 6);
    expect(start.y).toBeCloseTo(2 * S, 6);
  });

  it('falls back to geometric centroid when CoM sits directly on a joint (e.g. disc link)', () => {
    const o = new RevJoint('O', 0, 0, false, true);
    const a = new RevJoint('A', 4 * S, 0);
    const disc = new RealLink('OA', [o, a], 1, 1);
    disc.isCircle = true;
    disc.CoM = new Coord(0, 0);

    const start = linkAttachStartPoint(disc);
    expect(start.x).toBeCloseTo(2 * S, 6);
    expect(start.y).toBeCloseTo(0, 6);
  });
});
