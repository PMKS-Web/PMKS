// joint.ts first: the model modules form an import cycle that only initializes
// cleanly when entered here (see test-utils/verification/fixture.ts).
import '../../app/model/joint';
import { buildMechanism } from '../../test-utils/verification/fixture';
import { loaderBucketFixture } from '../../test-utils/verification/workshop-fixtures';
import { RealLink } from '../../app/model/link';
import { RealJoint } from '../../app/model/joint';

/**
 * A welded body is only worth drawing if it stays one body: four bars fused at
 * two joints. That the outline keeps its silhouette at every pose is the
 * gallery's rigidity sweep's to check; this is what the weld is made of.
 */
describe('a loader bucket welded out of four bars', () => {
  it('is one machine, and the bucket is one body of four', () => {
    const { mechanism, links } = buildMechanism(loaderBucketFixture());
    expect(mechanism.dof).toBe(1);
    expect(mechanism.isMechanismValid()).toBe(true);

    const bucket = links.find((link) => link.id === 'AMBCD') as RealLink;
    expect(bucket).toBeDefined();
    expect(bucket.subset.map((one) => one.id).sort()).toEqual(['AM', 'CD', 'MB', 'MC']);
  });

  it('welds only where the bucket meets itself', () => {
    const { joints } = buildMechanism(loaderBucketFixture());
    const welded = joints
      .filter((joint) => joint instanceof RealJoint && joint.isWelded)
      .map((joint) => joint.id)
      .sort();
    // A weld fuses everything meeting at its joint. At the arm pin or the tilt
    // pin it would have taken the arm or the tilt link into the bucket, which
    // is a different machine wearing the same drawing.
    expect(welded).toEqual(['C', 'M']);
  });

  it('rocks rather than going over the top, the way a loader does', () => {
    const { mechanism } = buildMechanism(loaderBucketFixture());
    const angles = mechanism.joints.map((frame) => {
      const arm = frame.find((joint) => joint.id === 'A')!;
      return Math.atan2(arm.y, arm.x);
    });
    const sweep = Math.max(...angles) - Math.min(...angles);
    expect(sweep).toBeGreaterThan(0.2);
    expect(sweep).toBeLessThan(2 * Math.PI - 0.1);
  });
});
