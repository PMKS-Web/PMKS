import { RevJoint } from './joint';
import { RealLink } from './link';
import { groupTransformRefusal } from './group-transform-refusal';

describe('groupTransformRefusal', () => {
  it('names the Lock when no hold is in the way', () => {
    expect(
      groupTransformRefusal({ applied: false, lockedJointIds: ['A', 'B'] }, 'translate').key
    ).toBe('selection.transform-locked');
  });

  it('names the hold for a turn or a resize', () => {
    const ab = new RealLink('AB', [new RevJoint('A', 0, 0), new RevJoint('B', 1, 0)]);
    ab.hold = 'angle';
    const refused = groupTransformRefusal(
      {
        applied: false,
        lockedJointIds: [],
        reason: 'held',
        brokenHolds: [{ link: ab, values: ['angle'] }],
      },
      'rotate'
    );
    expect(refused.key).toBe('selection.transform-held');
  });
});
