// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { Joint } from '../../app/model/joint';
import { buildMechanism } from '../../test-utils/verification/fixture';
import { PositionSolver } from '../../app/model/mechanism/position-solver';
import { doubleButterflyFixture } from '../../test-utils/verification/classic-fixtures';

// §2.7a again, and this time without a cylinder in it. The gripper needed the
// simultaneous solver because its plate and both arms are tied together; this
// one needs it for a structural reason instead — there is no four-bar loop in
// the linkage to peel off, so the ordering walk has nothing to start on. That
// is the property being tested, not an incidental fact about the drawing.

const built = buildMechanism(doubleButterflyFixture());
// Read straight after the build: the solver's statics describe whichever
// mechanism was solved last, and the next build overwrites them.
const solverSystem = PositionSolver.captureDriveState().simultaneousSystem;
const frames = built.mechanism.joints;
const at = (frame: Joint[], id: string) => frame.find((joint) => joint.id === id)!;
const span = (a: Joint, b: Joint) => Math.hypot(a.x - b.x, a.y - b.y);

const MOVING = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const ROUNDING = 2e-3;

describe('the double butterfly linkage', () => {
  it('is a mechanism the app will run', () => {
    expect(built.mechanism.dof).toBe(1);
    expect(built.mechanism.isMechanismValid()).toBe(true);
    for (const frame of frames) {
      for (const joint of frame) {
        expect(Number.isFinite(joint.x) && Number.isFinite(joint.y)).toBe(true);
      }
    }
  });

  it('is solved by the simultaneous solver, all six joints at once', () => {
    expect(solverSystem).toBeDefined();
    expect([...solverSystem!.unknownIds].sort()).toEqual(['E', 'F', 'G', 'H', 'I', 'J']);
    // Square, counted as residual rows: a coincidence or a rigid offset is two
    // rows and one constraint, and it is the rows that have to match.
    const rows = solverSystem!.constraints.reduce(
      (total, constraint) => total + (constraint.kind === 'rigidOffset' ? 2 : 1),
      0
    );
    expect(rows).toBe(12);
  });

  it('turns all the way round rather than jamming part way', () => {
    // One sample a degree, and the last is the first again: a rocking eight-bar
    // would come back with an out-and-back run instead.
    expect(frames.length).toBe(361);
    for (const id of MOVING) {
      expect(span(at(frames[0], id), at(frames[frames.length - 1], id))).toBeLessThan(ROUNDING);
    }
  });

  it('moves every one of its bodies, smoothly', () => {
    for (const id of MOVING) {
      const path = frames.map((frame) => at(frame, id));
      const xs = path.map((joint) => joint.x);
      const ys = path.map((joint) => joint.y);
      // A joint that barely moves would mean a chain hanging along for the ride
      // rather than a linkage that is genuinely tied together.
      expect(
        Math.max(...xs) - Math.min(...xs) + (Math.max(...ys) - Math.min(...ys))
      ).toBeGreaterThan(1);

      const steps = path.slice(1).map((joint, i) => span(joint, path[i]));
      // Judged against the neighboring steps rather than the average: the
      // linkage genuinely speeds up and slows down over a turn. What a Newton
      // solve falling to another root looks like is a step with no relation to
      // the ones either side of it, and that is orders of magnitude, not a
      // factor of a few.
      for (let i = 1; i < steps.length; i++) {
        expect(steps[i]).toBeLessThan(Math.max(steps[i - 1] * 6, 1e-3));
      }
    }
  });
});
