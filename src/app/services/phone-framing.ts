import { Coord } from '../model/coord';
import { Force } from '../model/force';
import { RealJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { ActiveObjService } from './active-obj.service';
import { Rect, centerOf, fitsInside } from './view-framing';

/**
 * True while a phone's software keyboard (or Safari's input accessory bar) is
 * active, so viewport resizes or sheet shifts do not reframe the drawing out
 * from under the number being edited.
 */
export function isPhoneKeyboardActive(isPhone: boolean, allowFocusedField = false): boolean {
  if (!isPhone) return false;
  if (document.documentElement.style.getPropertyValue('--keyboard-inset')) return true;
  if (allowFocusedField) return false;
  const focused = document.activeElement;
  return !!focused && focused.matches('input, textarea, select');
}

/**
 * Add top and bottom breathing room between the floating phone toolbar and the
 * bottom sheet/drawer so joint labels, ground hatches, and selection handles
 * never collide with chrome edges.
 */
export function applyPhoneTopInset(rect: Rect | null, isPhone: boolean): Rect | null {
  if (!rect || !isPhone) return rect;
  if (rect.height >= 140) {
    return { x: rect.x, y: rect.y + 16, width: rect.width, height: rect.height - 30 };
  }
  if (rect.height >= 70) {
    return { x: rect.x, y: rect.y + 10, width: rect.width, height: rect.height - 20 };
  }
  return rect;
}

/** Slightly looser fill on constrained phone bands so joint labels and hatches stay clear. */
export function phoneFitFill(rect: Rect, isPhone: boolean, defaultFill: number): number {
  return isPhone && rect.height < 320 ? 0.78 : defaultFill;
}

/** Unclamped zoom needed to fit `drawn` inside `free`, using phone-aware fill margin. */
export function fitZoomFor(drawn: Rect, free: Rect, isPhone: boolean, defaultFill: number): number {
  const fill = phoneFitFill(free, isPhone, defaultFill);
  return Math.min((free.width * fill) / drawn.width, (free.height * fill) / drawn.height);
}

/** Screen-space bounding box of the selected joint, link, force, or multi-selection, with touch padding. */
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
  } else if (active.objType === 'MultiSelection' && active.selectedParts?.length) {
    for (const part of active.selectedParts) {
      if (part instanceof RealJoint) points.push(part);
      else if (part instanceof RealLink) points.push(...part.joints);
      else if (part instanceof Force) points.push(part.startCoord, part.endCoord);
    }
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
  const isMulti = active.objType === 'MultiSelection';
  const sidePad = isMulti ? 36 : 30;
  const topPad = isMulti ? 84 : 46;
  const bottomPad = isMulti ? 52 : 48;
  return {
    x: minX - sidePad,
    y: minY - topPad,
    width: Math.max(0, maxX - minX) + sidePad * 2,
    height: Math.max(0, maxY - minY) + topPad + bottomPad,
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

/** Screen-space pan needed to bring the selected part into `free`, or `null` if hidden/unneeded. */
export function phoneRevealDelta(
  active: ActiveObjService | null,
  canvas: Rect | null,
  matrix: { a: number; d: number; e: number; f: number } | null,
  free: Rect | null
): { x: number; y: number } | null {
  if (!free || free.height < 80) return null;
  const box = selectedPartScreenBox(active, canvas, matrix);
  return box ? minimalPanToReveal(box, free) : null;
}

/** Target center and zoom while chrome slides around `drawn` inside `now`. */
export function chromeTargetView(
  drawn: Rect,
  now: Rect,
  heldView: { zoom: number; offset: { x: number; y: number } } | null,
  wasFramed: boolean,
  slack: number,
  fitZoom: number
): { center: { x: number; y: number }; zoom: number } {
  if (heldView) {
    const center = {
      x: centerOf(now).x + heldView.offset.x,
      y: centerOf(now).y + heldView.offset.y,
    };
    const landing: Rect = {
      x: center.x - (drawn.width * heldView.zoom) / 2,
      y: center.y - (drawn.height * heldView.zoom) / 2,
      width: drawn.width * heldView.zoom,
      height: drawn.height * heldView.zoom,
    };
    if (!wasFramed || fitsInside(landing, now, slack)) {
      return { center, zoom: heldView.zoom };
    }
  }
  return { center: centerOf(now), zoom: fitZoom };
}
