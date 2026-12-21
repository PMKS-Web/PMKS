import { PrisJoint, RealJoint, RevJoint } from '../joint';
import { RealLink } from '../link';
import { selectableLinks } from '../selection';
import type { MechanismPartition } from './mechanism-partition';

/**
 * Everything a machine's solve reads, as one string.
 *
 * Joints by place and kind, links by mass, inertia, center and shape,
 * forces by where they act and how hard, and the document-wide inputs the
 * constructor is handed. Two partitions with the same fingerprint solve to
 * the same frames, so the earlier ones can stand.
 */
export function solveFingerprint(
  partition: MechanismPartition,
  unitStr: string,
  gravity: boolean,
  inputVelocity: number,
  centerCount: number,
  varyingForceId?: string
): string {
  const joints = partition.joints.map((joint) => {
    const real = joint instanceof RealJoint ? joint : undefined;
    // Everything a slider's own solve reads: the slot's angle, whether its
    // riders may turn against it, and the mass the force solver hangs at the
    // joint. The last two belonged to the block and the coincident pin, so
    // they used to arrive in the *link* half of this fingerprint -- left out
    // of it, a typed mass or a change of joint type re-solved nothing.
    const slide =
      joint instanceof PrisJoint
        ? `${joint.angle_rad}${joint.rotates ? '' : 's'}m${joint.mass}`
        : '';
    // Spelled, not read off the class: a production build renames classes.
    const kind = joint instanceof PrisJoint ? 'P' : joint instanceof RevJoint ? 'R' : 'J';
    const flags = [real?.ground && 'g', real?.input && 'i', real?.isWelded && 'w']
      .filter(Boolean)
      .join('');
    return `${joint.id}@${joint.x},${joint.y}:${kind}${flags}${slide}`;
  });
  const links = partition.links.map((link) => {
    const body = link instanceof RealLink ? link : undefined;
    const pins = link.joints.map((joint) => joint.id).join('');
    const subset = body?.subset.map((part) => part.id).join('+') ?? '';
    // Solved frames also carry the outline of each welded member. The length
    // of the compound's path alone can't tell which member is drawn as a disc.
    const discs = selectableLinks([link])
      .filter((part) => part.isCircle)
      .map((part) => part.id)
      .join(',');
    const shape = `o${discs}d${varyingForceId ? '' : (body?.d.length ?? '')}`;
    const center = `${body?.CoM.x ?? ''},${body?.CoM.y ?? ''}`;
    const inertia = `m${link.mass}I${body?.massMoI ?? ''}`;
    const kind = body ? 'L' : 'K';
    return `${link.id}[${pins}]${kind}${inertia}c${center}${shape}s${subset}`;
  });
  const forces = partition.forces.map((force) => {
    if (force.id === varyingForceId) {
      const { x, y } = force.startCoord;
      return `${force.id}>${force.link.id}@${x.toFixed(8)},${y.toFixed(8)}:${force.angleRad.toFixed(8)}:${force.local}`;
    }
    const from = `${force.startCoord.x},${force.startCoord.y}`;
    const to = `${force.endCoord.x},${force.endCoord.y}`;
    const at = `${from}-${to}`;
    return `${force.id}>${force.link.id}@${at}m${force.mag}${force.local ? 'l' : ''}${force.arrowOutward ? 'out' : 'in'}`;
  });
  return [
    joints.join('|'),
    links.join('|'),
    forces.join('|'),
    gravity,
    unitStr,
    inputVelocity,
    centerCount,
  ].join('#');
}
