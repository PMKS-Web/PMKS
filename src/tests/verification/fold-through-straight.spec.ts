import '../../app/model/joint';
import { buildMechanism } from '../../test-utils/verification/fixture';
import {
  equalSidedFourBarFixture,
  redundantParallelCrankFixture,
} from '../../test-utils/verification/fixtures';

/**
 * The two linkages that are hardest to solve, kept side by side.
 *
 * Both were reported from shared links, and both are the same *kind* of
 * difficulty rather than the same bug: a place where the geometry stops telling
 * the solver which way to go, and it has to come back on the branch it left on.
 *
 * - A four-bar with four equal sides folds flat twice a turn. At a quarter and
 *   three-quarters every joint is on one line -- the change point -- and from
 *   there the mechanism can continue as a parallelogram or cross over into the
 *   anti-parallelogram. Either is a valid assembly; only one is the motion the
 *   reader was watching.
 * - A parallelogram with a third parallel crank is the mobility case:
 *   Gruebler's count says zero because the third crank repeats what the first
 *   two said, and it turns perfectly well. `redundant-parallel-crank.spec.ts`
 *   covers the counting; what is checked here is the *motion*, which is the
 *   half a reader sees.
 *
 * What both assert is the same thing, and it is deliberately about the whole
 * cycle rather than about any one pose: the drawing comes home. A branch flip
 * shows up as a cycle that ends somewhere the start was not, or as a bar whose
 * length jumps, which `gallery-rigidity.spec.ts` checks for both.
 */
describe('a linkage that folds through a straight line', () => {
  /** How far each joint ended from where it began. */
  function closes(built: ReturnType<typeof buildMechanism>): number {
    const frames = built.mechanism.joints;
    const first = frames[0];
    const last = frames[frames.length - 1];
    return Math.max(
      ...first.map((joint, index) => Math.hypot(last[index].x - joint.x, last[index].y - joint.y))
    );
  }

  for (const [name, fixture] of [
    ['a rhombus', equalSidedFourBarFixture],
    ['the redundant-crank parallelogram', redundantParallelCrankFixture],
  ] as const) {
    it(`turns ${name} all the way round and comes home`, () => {
      const built = buildMechanism(fixture());
      expect(built.mechanism.dof).toBe(1);
      expect(built.mechanism.isMechanismValid()).toBe(true);
      expect(closes(built)).toBeLessThan(1e-3);
    });
  }

  it('and passes through the fold rather than stopping at it', () => {
    // The two flat poses are a quarter and three-quarters of the way round. A
    // solver that gives up at a change point ends its cycle there, so the count
    // of samples is what says it went through: a full turn, not a quarter of
    // one.
    const built = buildMechanism(equalSidedFourBarFixture());
    const frames = built.mechanism.joints;
    expect(frames.length).toBeGreaterThan(300);

    // Flat means every joint on one line, which is what the fold is. It has to
    // happen -- a rhombus cannot go round without it -- and the drawing has to
    // be somewhere else by the end.
    const spread = frames.map((frame) => {
      const ys = frame.map((joint) => joint.y);
      return Math.max(...ys) - Math.min(...ys);
    });
    expect(Math.min(...spread)).toBeLessThan(1e-3);
    expect(Math.max(...spread)).toBeGreaterThan(1);
  });
});
