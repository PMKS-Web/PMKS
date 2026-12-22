// joint.ts first: see the import-cycle note in test-utils/verification/fixture.ts.
import '../../app/model/joint';
import { Joint } from '../../app/model/joint';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { buildMechanism, MechanismFixture } from '../../test-utils/verification/fixture';
import { togglePressFixture } from '../../test-utils/verification/library-fixtures';
import {
  riderOnASlotToAGroundedSliderFixture,
  slideAssembliesLinkedThroughASliderFixture,
} from '../../test-utils/verification/placement-order-fixtures';

/**
 * A grounded slider is known before the position walk begins, but it has no
 * position for this sample until its own step has run (#334). A step that
 * measured from it before then measured from the previous sample: a link
 * changed length, or a rider was put on last sample's slot line. Both fixtures
 * are drawn so the walk reaches such a step before the slider's own.
 */
function solved(fixture: MechanismFixture) {
  const { mechanism } = buildMechanism(fixture);
  const at = (frame: Joint[], id: string) => frame.find((one) => one.id === id)!;
  const span = (frame: Joint[], a: string, b: string) =>
    Math.hypot(at(frame, a).x - at(frame, b).x, at(frame, a).y - at(frame, b).y);
  /** The largest change in a bar's length over the cycle. */
  const drift = (a: string, b: string) => {
    const lengths = mechanism.joints.map((frame) => span(frame, a, b));
    return Math.max(...lengths) - Math.min(...lengths);
  };
  return { mechanism, at, drift };
}

describe('measuring from a grounded slider only once it is placed', () => {
  it('holds the link from a slider to a guided rod at its drawn length', () => {
    const { mechanism, drift } = solved(slideAssembliesLinkedThroughASliderFixture());

    expect(mechanism.failure).toBeUndefined();
    expect(mechanism.isMechanismValid()).toBe(true);
    expect(mechanism.joints.length).toBeGreaterThan(300);
    // DE is the link the vertical rod is located by. Measured from E's pose
    // one sample late, the rod barely moved, E was then placed from it, and EG
    // changed length by more than a model unit.
    for (const [a, b] of ['AB', 'BG', 'EG', 'DE']) {
      expect(drift(a, b), `${a}${b} changed length`).toBeLessThan(1e-9);
    }
  });

  it('keeps the rider on the slot that runs out to the slider', () => {
    const { mechanism, at, drift } = solved(riderOnASlotToAGroundedSliderFixture());

    expect(mechanism.failure).toBeUndefined();
    expect(mechanism.isMechanismValid()).toBe(true);
    expect(mechanism.joints.length).toBeGreaterThan(300);
    for (const [a, b] of ['BC', 'CD', 'CE', 'EF', 'EH', 'CG']) {
      expect(drift(a, b), `${a}${b} changed length`).toBeLessThan(1e-9);
    }
    // The distance from H to the line CG. The end check only measures along
    // the slot, so a rider placed against last sample's line passed it.
    for (const frame of mechanism.joints) {
      const c = at(frame, 'C');
      const g = at(frame, 'G');
      const h = at(frame, 'H');
      const off =
        ((g.x - c.x) * (h.y - c.y) - (g.y - c.y) * (h.x - c.x)) / Math.hypot(g.x - c.x, g.y - c.y);
      expect(Math.abs(off)).toBeLessThan(1e-9);
    }
  });

  it('does not measure a driven cylinder mount from an unplaced grounded slider', () => {
    const base = togglePressFixture(MODEL_SCALE);
    const reordered: MechanismFixture = {
      ...base,
      joints: [...base.joints].reverse(),
      links: [...base.links].reverse(),
    };
    const original = solved(base);
    const { mechanism, drift } = solved(reordered);

    expect(original.mechanism.failure).toBeUndefined();
    expect(mechanism.failure).toBeUndefined();
    expect(mechanism.isMechanismValid()).toBe(true);
    expect(mechanism.joints.length).toBe(original.mechanism.joints.length);
    for (const link of base.links) {
      for (let i = 0; i < link.joints.length; i++) {
        for (let j = i + 1; j < link.joints.length; j++) {
          const [a, b] = [link.joints[i], link.joints[j]];
          expect(drift(a, b), `${a}${b} changed length`).toBeLessThan(1e-9);
        }
      }
    }
  });
});
