// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { PrisJoint } from '../../app/model/joint';
import { buildMechanism } from '../../test-utils/verification/fixture';
import { ellipticalTrammelFixture } from '../../test-utils/verification/slot-fixtures';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { solveKinematics } from '../../test-utils/verification/solve';

/**
 * Rates on a mechanism carried entirely on sliding joints.
 *
 * `e2e/template-graphs.mjs` differences every plotted series against the
 * position it derives from, and it was the only thing in the suite asking
 * this question of a mechanism standing on nothing but guides. That is how a
 * rate defect here could cost a browser run to find and go unnoticed in a
 * green unit suite -- so the reproduction lives here now. The scissor lift's
 * twin of it is in `scissor-lift.spec.ts`.
 *
 * Built in the units a slide steps in: `ellipticalTrammelFixture(true, 1)`
 * comes back `dead-position` with one sample, because a driven slide steps in
 * internal units.
 */
const drivenTrammel = () => buildMechanism(ellipticalTrammelFixture(true, MODEL_SCALE), 'adaptive');

describe('a mechanism whose ends all slide', () => {
  // The shape a slider becoming one joint creates, and the gap in the loop walk
  // it walked into. Before the fold this bar ran guide, A, bar, B, guide, with
  // two non-ground joints in the middle for `findGround` to walk; after it, it
  // is one edge between two ground joints, and `determineLoops` handed the
  // first neighbor straight to `findGround` without asking whether that
  // neighbor was itself a ground. Two ground *pins* joined by one bar are
  // frame, so the gap never showed; two ground *guides* joined by one bar are
  // this mechanism. With no loop recorded the rates fell to
  // `determineLooplessKinematics`, which models the drive as a rotation about
  // the input joint: B was handed a large velocity across its own slot and
  // driven A was left at exactly zero.
  it('moves an elliptical trammel at the rate its positions imply', () => {
    const { mechanism } = drivenTrammel();
    const trace = solveKinematics({ mechanism } as never);
    const mid = Math.floor(trace.steps / 2);
    const sliders = mechanism.joints[0].filter(
      (joint): joint is PrisJoint => joint instanceof PrisJoint
    );

    // Each joint's velocity lies along its own slot. The cross product against
    // the slot direction is the whole constraint, and it is what a rate solved
    // without the slot in the system cannot satisfy by accident.
    for (const slider of sliders) {
      const [vx, vy] = trace.jointVel[mid][slider.id] ?? [NaN, NaN];
      const across = Math.abs(-Math.sin(slider.slotAngle) * vx + Math.cos(slider.slotAngle) * vy);
      expect(across, `${slider.id} off its slot`).toBeLessThan(1e-6 * Math.hypot(vx, vy) + 1e-6);
    }
  });
});
