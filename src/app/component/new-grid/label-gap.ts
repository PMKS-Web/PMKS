import { CanvasLabel } from '../../services/canvas-labels.service';

/** A rectangle in the drawing's own coordinates. */
export interface GapRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The area the line-gap mask covers, in the drawing's own coordinates: the
 * drawing with a wide margin, for the rails that run past their pins. Not
 * unbounded -- a mask region of a billion units drew nothing at all, which
 * blanked every line it was applied to.
 */
export function labelGapRegion(
  joints: { x: number; y: number }[],
  drawingScale: number
): GapRegion {
  if (!joints.length) return { x: -1, y: -1, width: 2, height: 2 };
  const xs = joints.map((joint) => joint.x);
  const ys = joints.map((joint) => joint.y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const margin = span * 2 + drawingScale * 20;
  return {
    x: Math.min(...xs) - margin,
    y: Math.min(...ys) - margin,
    width: Math.max(...xs) - Math.min(...xs) + 2 * margin,
    height: Math.max(...ys) - Math.min(...ys) + 2 * margin,
  };
}

/**
 * Where a name's line gap sits, in the drawing's own y-up frame: the text's
 * rotation is a screen one, so it turns the other way here.
 */
export function labelGapTransform(tag: CanvasLabel): string {
  return `translate(${tag.x} ${tag.y})` + (tag.angle ? ` rotate(${-tag.angle})` : '');
}
