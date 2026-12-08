import type { Force } from '../../model/force';
import { Joint, PrisJoint } from '../../model/joint';
import type { Link } from '../../model/link';
import type { MechanismService } from '../../services/mechanism.service';

export interface JointDragSnapshot {
  id: string;
  x: number;
  y: number;
  slot?: { carrier: Link; a: Joint; b: Joint };
}

export function captureJointDrag(joint: Joint): JointDragSnapshot {
  const snapshot: JointDragSnapshot = { id: joint.id, x: joint.x, y: joint.y };
  if (joint instanceof PrisJoint && joint.carrier && joint.slotJointA && joint.slotJointB) {
    snapshot.slot = { carrier: joint.carrier, a: joint.slotJointA, b: joint.slotJointB };
  }
  return snapshot;
}

export function restoreJointDrag(
  joint: Joint,
  back: JointDragSnapshot | undefined,
  mechanism: MechanismService
): boolean {
  if (!back) return false;
  const moved = joint.x !== back.x || joint.y !== back.y;
  joint.x = back.x;
  joint.y = back.y;
  if (joint instanceof PrisJoint && joint.isDangling && back.slot) {
    const { carrier, a, b } = back.slot;
    const root = mechanism.rootLinkOwning(carrier);
    if (root) {
      joint.slideOn(root, a, b);
      return true;
    }
  }
  return moved;
}

export interface ForceDragSnapshot {
  id: string;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  angle: number;
}

/** Restore both the handle geometry and the direction used by the force model. */
export function restoreForceDrag(force: Force, back?: ForceDragSnapshot): boolean {
  if (
    !back ||
    (force.startCoord.x === back.sx &&
      force.startCoord.y === back.sy &&
      force.endCoord.x === back.ex &&
      force.endCoord.y === back.ey &&
      force.angleRad === back.angle)
  ) {
    return false;
  }
  force.startCoord.x = back.sx;
  force.startCoord.y = back.sy;
  force.endCoord.x = back.ex;
  force.endCoord.y = back.ey;
  if (back.sx === back.ex && back.sy === back.ey) force.setCollapsedDirection(back.angle);
  else force.updateInternalValues();
  return true;
}
