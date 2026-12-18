import { SettingsService } from '../services/settings.service';
import { cylinderCreationLayout } from './cylinder';
import { CylinderGestureEnd } from './cylinder-gesture-ends';
import { OperationRefusal } from './joint-operation-permission';

/** A refused cylinder gesture, and the smallest span that would have built. */
export interface CylinderGestureRefusal extends OperationRefusal {
  minimum: number;
}

/**
 * Why a gesture that ends on a joint builds nothing: the joint is closer to
 * where it started than the smallest cylinder spans (#369).
 *
 * A short gesture is lengthened, which needs a free end to move. Ending on a
 * joint there is none: that joint stays where it is, and so does a start on a
 * joint, a link or the grid point the reader chose. Built anyway, the part was
 * laid out at its smallest and the rod squeezed in to reach the joint, landing
 * under its floor while the preview showed a longer part. A gesture with a free
 * end is still lengthened, as `cylinderGestureEnds` says.
 */
export function cylinderGestureRefusal(
  start: CylinderGestureEnd,
  end: CylinderGestureEnd,
  cylinderScale: number = SettingsService.cylinderObjectScale
): CylinderGestureRefusal | undefined {
  const target = end.joint;
  if (!target || target === start.joint) return undefined;
  const { span } = cylinderCreationLayout(start.at, end.at, cylinderScale);
  const drawn = Math.hypot(end.at.x - start.at.x, end.at.y - start.at.y);
  // The layout is bisected to well under the coordinates' six decimals, so a
  // gesture at exactly the smallest span measures equal rather than short.
  if (span - drawn <= 1e-6) return undefined;
  return {
    code: 'cylinder.too-close',
    short: 'Too close for a cylinder',
    long: `Joint ${target.id} is too close for a cylinder. End it farther away.`,
    minimum: span,
  };
}
