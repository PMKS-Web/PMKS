// joint.ts first: see the import-cycle note in fixture.ts.
import '../../app/model/joint';
import { Joint, PrisJoint, RealJoint } from '../../app/model/joint';
import { Link } from '../../app/model/link';
import { assignBodies, BodyAssignment } from '../../app/model/mechanism/bodies';
import { grueblerCount } from '../../app/model/mechanism/freedoms';
import { constraintSystemOf, freedomsOf } from '../../app/model/mechanism/mobility';
import { Edit, pinInSlotAt, unweldedAt } from '../../app/model/mechanism/mobility-edits';
import { buildDrawing, MechanismFixture } from '../../test-utils/verification/fixture';
import { FIXTURE_GALLERY } from '../../test-utils/verification/fixture-gallery';
import { Action, applied } from '../../test-utils/verification/follow-advice';
import { reciprocatingSawFixture } from '../../test-utils/verification/part2-library-fixtures';
import { bracedConnectingRodFixture } from '../../test-utils/verification/student-mistake-fixtures';

/**
 * A change of structure counted before anyone makes it -- Pin-in-slot on a
 * Prismatic joint, a weld taken out -- has to count what the change leaves.
 * The setup drawer offers a fix only once it counts, so a count that differs
 * from the drawing the fix leaves is advice that is wrong in one direction or
 * the other: a working fix held back, or a broken one offered.
 *
 * Each candidate in every gallery drawing is counted both ways: as predicted,
 * and as the drawing reads once the change is made (`applied`).
 */
describe('a change of structure, counted before it is made', () => {
  /** Gruebler's count and the rank's, which together say what the drawer believes. */
  function countsOf(
    joints: Joint[],
    links: Link[],
    assignment: BodyAssignment,
    rotates?: (joint: PrisJoint) => boolean
  ) {
    const system = constraintSystemOf(joints, links, assignment, rotates);
    return {
      bodies: assignment.movingBodies.size,
      counted: grueblerCount(joints, links, assignment, rotates),
      free: system ? freedomsOf(system) : undefined,
    };
  }

  function predicted(joints: Joint[], links: Link[], edit: Edit) {
    return countsOf(joints, edit.links ?? links, edit.assignment, edit.rotates);
  }

  function made(fixture: MechanismFixture, action: Action) {
    const after = buildDrawing(applied(fixture, action));
    return countsOf(after.joints, after.links, assignBodies(after.joints, after.links));
  }

  /** Every change the drawer could count in this drawing, both ways. */
  function comparisons(fixture: MechanismFixture) {
    const { joints, links } = buildDrawing(fixture);
    const welded = new Set(fixture.welds ?? []);
    return joints.flatMap((joint) => {
      if (!(joint instanceof RealJoint) || !welded.has(joint.id)) return [];
      const kind = joint instanceof PrisJoint ? 'pin-in-slot' : 'unweld';
      if (joint instanceof PrisJoint && (joint.rotates || joint.isSealed)) return [];
      const edit =
        joint instanceof PrisJoint
          ? pinInSlotAt(joints, links, joint)
          : unweldedAt(joints, links, joint);
      if (!edit) return [];
      return [
        {
          change: `${kind} ${joint.id}`,
          predicted: predicted(joints, links, edit),
          made: made(fixture, { kind, joint: joint.id }),
        },
      ];
    });
  }

  it('counts a connecting rod braced by a separate bar as the triangle it leaves', () => {
    const [pinInSlot] = comparisons(bracedConnectingRodFixture());
    expect(pinInSlot.change).toBe('pin-in-slot C');
    expect(pinInSlot.predicted).toEqual(pinInSlot.made);
    expect(pinInSlot.predicted.free).toBe(1);
  });

  it('keeps the slot a split compound carries, on the piece that holds both its ends', () => {
    // The saw carriage CDE is CD and CE welded at the Prismatic slider C, and
    // the crank pin B rides a slot cut between C and D. Pin-in-slot at C leaves
    // CD carrying that slot and CE hanging from C.
    const [pinInSlot] = comparisons(reciprocatingSawFixture());
    expect(pinInSlot.change).toBe('pin-in-slot C');
    expect(pinInSlot.predicted).toEqual(pinInSlot.made);
    expect(pinInSlot.predicted.counted).toBe(3);
  });

  it('agrees with the drawing the change leaves, for every gallery drawing', () => {
    const disagreements = FIXTURE_GALLERY.flatMap((entry) =>
      comparisons(entry.fixture)
        .filter((one) => JSON.stringify(one.predicted) !== JSON.stringify(one.made))
        .map(
          (one) =>
            `${entry.name}, ${one.change}: predicted ${JSON.stringify(one.predicted)}, ` +
            `made ${JSON.stringify(one.made)}`
        )
    );
    expect(disagreements).toEqual([]);
  });
});
