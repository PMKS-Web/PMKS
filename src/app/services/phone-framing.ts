import { Coord } from '../model/coord';
import { ActiveObjService } from './active-obj.service';
import { Rect, centerOf } from './view-framing';

/**
 * True while a phone's software keyboard (or Safari's input accessory bar) is
 * active, so viewport resizes or sheet shifts do not reframe the drawing out
 * from under the number being edited.
 */
export function isPhoneKeyboardActive(isPhone: boolean): boolean {
  if (!isPhone) return false;
  if (document.documentElement.style.getPropertyValue('--keyboard-inset')) return true;
  const focused = document.activeElement;
  return !!focused && focused.matches('input, textarea, select');
}

/** Screen-space bounding box of the selected joint, link, or force, with touch padding. */
export function selectedPartScreenBox(
  active: ActiveObjService | null,
  canvas: Rect | null,
  matrix: { a: number; d: number; e: number; f: number } | null
): Rect | null {
  if (!active || !canvas || !matrix) return null;
  const points: Coord[] = [];
  if (active.objType === 'Joint' && active.selectedJoint) {
    points.push(active.selectedJoint);
  } else if (active.objType === 'Link' && active.selectedLink) {
    for (const j of active.selectedLink.joints) points.push(j);
  } else if (active.objType === 'Force' && active.selectedForce) {
    points.push(active.selectedForce.startCoord, active.selectedForce.endCoord);
  }
  if (!points.length) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    const sx = canvas.x + matrix.a * p.x + matrix.e;
    const sy = canvas.y + matrix.d * -p.y + matrix.f;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  const r = 18;
  return {
    x: minX - r,
    y: minY - r,
    width: Math.max(0, maxX - minX) + r * 2,
    height: Math.max(0, maxY - minY) + r * 2,
  };
}

/**
 * Minimal screen-space pan (preserving zoom) needed to bring `box` inside
 * `free` with `pad` pixels of clearance, or `null` when already visible.
 */
export function minimalPanToReveal(
  box: Rect,
  free: Rect,
  pad = 16
): { x: number; y: number } | null {
  const minX = free.x + pad;
  const maxX = free.x + free.width - pad;
  const minY = free.y + pad;
  const maxY = free.y + pad < free.y + free.height - pad ? free.y + free.height - pad : minY;
  if (maxX <= minX || maxY <= minY) return null;

  const right = box.x + box.width;
  const bottom = box.y + box.height;
  let dx = 0;
  let dy = 0;

  if (box.width > maxX - minX) dx = centerOf(free).x - centerOf(box).x;
  else if (box.x < minX) dx = minX - box.x;
  else if (right > maxX) dx = maxX - right;

  if (box.height > maxY - minY) dy = centerOf(free).y - centerOf(box).y;
  else if (box.y < minY) dy = minY - box.y;
  else if (bottom > maxY) dy = maxY - bottom;

  return Math.abs(dx) < 2 && Math.abs(dy) < 2 ? null : { x: dx, y: dy };
}
