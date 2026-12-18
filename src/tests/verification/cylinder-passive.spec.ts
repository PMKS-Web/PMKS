// joint.ts first: the model modules form an import cycle that only
// initializes cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { buildMechanismAtScale } from '../../test-utils/verification/fixture';
import {
  actionOfFix,
  followAdvice,
  readDrawing,
} from '../../test-utils/verification/follow-advice';
import { read } from '../../test-utils/verification/issue-text';
import {
  cylinderCouplerFixture,
  cylinderTriangleFixture,
  followerCylinderFixture,
  mixedCylinderFixture,
  ramGroundedAtItsFreeEndFixture,
  ramWithAFreeEndFixture,
} from '../../test-utils/verification/passive-cylinder-fixtures';
import { MODEL_SCALE } from '../../app/model/render-scale';
import { MechanismFixture } from '../../test-utils/verification/fixture';

/**
 * A cylinder is a sliding joint, and nothing drives it but an input.
 *
 * A cylinder nothing drives adds its freedom like any Prismatic joint: the
 * count is Gruebler's, and a drawing that relies on a ram to stay one length
 * is refused and told so. The one exception is a cylinder with both ends on one
 * rigid body, which cannot slide at all (S25, `cylinder-frozen-body.spec.ts`).
 * These drawings once ran because a passive ram held its length; now they say
 * where the freedom is.
 */

const S = MODEL_SCALE;

function built(fixture: MechanismFixture) {
  return buildMechanismAtScale(fixture, 1 * S);
}

describe('a cylinder nothing drives', () => {
  const REFUSED: [string, (scale?: number) => MechanismFixture, number][] = [
    ['a four-bar whose coupler it is', cylinderCouplerFixture, 2],
    ['a triangle of three, one each', cylinderTriangleFixture, 3],
    // Four moving bodies, five one-freedom joints: 3 * 4 - 2 * 5 = 2.
    ['a ram grounded at both ends of a four-bar', ramGroundedAtItsFreeEndFixture, 2],
    ['one left free beside one the machine moves', mixedCylinderFixture, 2],
  ];
  for (const [name, fixture, dof] of REFUSED) {
    it(`adds its freedom to ${name}`, () => {
      const { mechanism } = built(fixture(S));
      expect(mechanism.dof).toBe(dof);
      expect(mechanism.isMechanismValid()).toBe(false);
    });
  }

  it('still follows where the machine decides its length', () => {
    const { mechanism } = built(followerCylinderFixture(S));
    expect(mechanism.dof).toBe(1);
    expect(mechanism.isMechanismValid()).toBe(true);
    const along = (frame: number) => {
      const at = (id: string) => mechanism.joints[frame].find((joint) => joint.id === id)!;
      return Math.hypot(at('P').x - at('G').x, at('P').y - at('G').y);
    };
    const spans = mechanism.joints.map((_, frame) => along(frame));
    expect(Math.max(...spans) - Math.min(...spans)).toBeGreaterThan(0.2 * S);
  });
});

describe('what the drawer says about it', () => {
  it('names the cylinder as the loose part, with fixes that hold it', () => {
    const [machine] = readDrawing(cylinderCouplerFixture()).machines;
    const blocker = machine.readiness.checks.find((check) => check.severity === 'blocker')!;
    expect(blocker.kind).toBe('wrong-freedom');
    // The cylinder (by its barrel) and the link it leaves loose.
    expect(read(blocker).parts).toEqual(expect.arrayContaining(['BN', 'CD']));
    expect(blocker.fixes.map(actionOfFix)).toEqual([
      { kind: 'weld', joint: 'C' },
      { kind: 'ground', joint: 'C' },
      { kind: 'weld', joint: 'B' },
    ]);
    // Nothing is holding anything, so nothing says so.
    expect(machine.readiness.checks.some((check) => check.severity === 'note')).toBe(false);
  });

  it('runs once its advice has been followed', () => {
    const walks = [
      cylinderCouplerFixture(),
      ramWithAFreeEndFixture(),
      ramGroundedAtItsFreeEndFixture(),
      mixedCylinderFixture(),
    ].map((fixture) => {
      const walk = followAdvice({
        seed: 0,
        base: 'cylinder',
        intended: fixture,
        broken: fixture,
        mistakes: [],
      });
      return { outcome: walk.outcome, actions: walk.steps.map((step) => step.action) };
    });
    expect(walks).toEqual([
      { outcome: 'runs', actions: [{ kind: 'weld', joint: 'C' }] },
      // Two steps: grounding C leaves the ram's length and the arm free, and
      // grounding F then holds both.
      {
        outcome: 'runs',
        actions: [
          { kind: 'ground', joint: 'C' },
          { kind: 'ground', joint: 'F' },
        ],
      },
      { outcome: 'runs', actions: [{ kind: 'ground', joint: 'C' }] },
      { outcome: 'runs', actions: [{ kind: 'weld', joint: 'H' }] },
    ]);
  });
});
