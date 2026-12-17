import { Joint, PrisJoint, RealJoint } from '../../model/joint';

/**
 * Everything the slider marks are drawn from, as one string: when it is
 * unchanged, the marks and channels from last time are still right.
 *
 * The mark radius, the links' paint and the drive directions first, then each
 * joint's place and state.
 */
export function slotMarksKey(joints: Joint[], r: number, paint: string, forward: string): string {
  return (
    `${r}|${paint}|${forward}|` +
    joints
      .map((joint) => {
        const real = joint as RealJoint;
        const base = `${joint.id},${joint.x.toFixed(6)},${joint.y.toFixed(6)},${real.ground},${real.input},${real.isWelded}`;
        // Rebinding a slot changes its channel without moving anything, and a
        // grounded guide's angle turns its whole mark while every coordinate
        // in the mechanism stays exactly where it was -- so both have to be in
        // here, or editing the angle field redraws nothing.
        //
        // `rotates` too: it decides whether the mark draws a weld plate or
        // its riders, and it moves no joint at all. The bit lived on the
        // coincident pin, so it used to arrive in that joint's own `base`.
        return joint instanceof PrisJoint
          ? `${base},${joint.rotates},${joint.angle_rad},${joint.carrier?.id},${joint.slotJointA?.id},${joint.slotJointB?.id}`
          : base;
      })
      .join(';')
  );
}
