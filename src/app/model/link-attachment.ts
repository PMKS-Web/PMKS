import { Coord } from './coord';
import { RealLink } from './link';
import { uniformBodyOf } from './uniform-body';

/**
 * A compound selection does not identify which primitive receives an
 * attachment, and a cylinder's barrel or rod takes none: grafting a joint onto
 * a member leaves it with three joints, and the part stops being a cylinder.
 */
export function compoundAttachmentRefusal(
  link: RealLink,
  isCylinderMember: (link: RealLink) => boolean = () => false
) {
  if (!link.isWelded) return undefined;
  const picked = link.lastSelectedSublink;
  if (picked == null) {
    return {
      short: 'pick a sub-link',
      long: 'This is a welded compound link. Click one of its individual links to choose where to attach.',
    };
  }
  return picked instanceof RealLink && isCylinderMember(picked)
    ? {
        short: 'part of a cylinder',
        long: 'That is part of a cylinder. Click another link in this body to attach there.',
      }
    : undefined;
}

/**
 * Where a panel-triggered Attach Link anchors on `link`: its center of mass
 * (or the selected sub-link's on a welded compound), falling back to the
 * geometric centroid when the CoM sits directly on an existing joint (e.g. a
 * link drawn as a disc centered on its ground pin), and then to the midpoint
 * of a pair of its joints. A bar given one link from the panel already has a
 * joint at its middle, and a second press must not stack a new joint on it.
 */
export function linkAttachStartPoint(link: RealLink): Coord {
  const target =
    link.isWelded && link.lastSelectedSublink instanceof RealLink ? link.lastSelectedSublink : link;
  const joints = target.joints;
  const free = (at: { x: number; y: number }) =>
    joints.every((j) => Math.hypot(j.x - at.x, j.y - at.y) > 1e-6);
  const midpoints = joints.flatMap((a, i) =>
    joints.slice(i + 1).map((b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }))
  );
  const candidates = [target.CoM, uniformBodyOf(joints).centroid, ...midpoints];
  const at = candidates.find(free) ?? target.CoM;
  return new Coord(at.x, at.y);
}
