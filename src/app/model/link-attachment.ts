import { Coord } from './coord';
import { RealLink } from './link';
import { uniformBodyOf } from './uniform-body';

/** A compound selection does not identify which primitive receives an attachment. */
export function compoundAttachmentRefusal(link: RealLink) {
  return link.isWelded && link.lastSelectedSublink == null
    ? {
        short: 'pick a sub-link',
        long: 'This is a welded compound link. Click one of its individual links to choose where to attach.',
      }
    : undefined;
}

/**
 * Where a panel-triggered Attach Link anchors on `link`: its center of mass
 * (or the selected sub-link's on a welded compound), falling back to the
 * geometric centroid when the CoM sits directly on an existing joint (e.g. a
 * link drawn as a disc centered on its ground pin).
 */
export function linkAttachStartPoint(link: RealLink): Coord {
  const target =
    link.isWelded && link.lastSelectedSublink instanceof RealLink ? link.lastSelectedSublink : link;
  const com = target.CoM;
  const onJoint = target.joints.some((j) => Math.hypot(j.x - com.x, j.y - com.y) < 1e-6);
  if (onJoint) {
    const center = uniformBodyOf(target.joints).centroid;
    return new Coord(center.x, center.y);
  }
  return new Coord(com.x, com.y);
}
