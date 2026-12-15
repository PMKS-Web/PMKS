import { SnapGuide, SnapPoint, snapToAxes } from './axis-snap';
import { Coord } from './coord';

/** The preview and commit stay free unless Option requests an angle snap. */
export function placementBearing(start: Coord | undefined, end: Coord, snap: boolean): Coord {
  if (!start || !snap) return end;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length < 1e-9) return end;
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(end.y - start.y, end.x - start.x) / step) * step;
  return new Coord(start.x + length * Math.cos(angle), start.y + length * Math.sin(angle));
}

/**
 * Option held while dragging a joint of a binary bar: the bar's bearing from
 * its other end, rounded to fifteen degrees with its length kept free. A joint
 * on several bars takes whichever bar needs the smallest nudge, so each one
 * snaps as the cursor nears its own fifteen-degree line.
 */
export function jointBearingSnap(wanted: Coord, partners: Coord[]): Coord {
  let best = wanted;
  let nudge = Infinity;
  for (const partner of partners) {
    const snapped = placementBearing(partner, wanted, true);
    const distance = Math.hypot(snapped.x - wanted.x, snapped.y - wanted.y);
    if (distance < nudge) [best, nudge] = [snapped, distance];
  }
  return best;
}

export interface CreationPlacement {
  point: Coord;
  guides: SnapGuide[];
}

export interface CreationPlacementInput {
  start?: Coord;
  /** Cursor after grid snap (or raw cursor when Option suspends snapping). */
  wanted: Coord;
  /** Existing joint under the cursor to merge onto, if any. */
  mergeTarget?: SnapPoint;
  /** Visible non-slider joints that can supply horizontal/vertical axes. */
  references: SnapPoint[];
  /** Axis-snap tolerance in model units. */
  tolerance: number;
  /** Whether Snap to Alignment is active (setting enabled and Option not held). */
  alignAllowed: boolean;
  /** Whether Option/Alt is held (requests 15-degree bearing, suspends axis snap). */
  snapSuspended: boolean;
}

/**
 * Resolve where a new link or cylinder point lands and which alignment guides
 * explain it. Precedence matches dragging an existing joint:
 *   1. Merge onto a captured target joint (no alignment guides).
 *   2. Option/Alt held: bypass alignment snap and request a 15-degree bearing.
 *   3. Otherwise: grid-snapped point squared onto nearby joint (and start) axes
 *      when Snap to Alignment is enabled.
 */
export function resolveCreationPlacement(input: CreationPlacementInput): CreationPlacement {
  if (input.mergeTarget) {
    return {
      point: new Coord(input.mergeTarget.x, input.mergeTarget.y),
      guides: [],
    };
  }
  if (input.snapSuspended) {
    return {
      point: placementBearing(input.start, input.wanted, true),
      guides: [],
    };
  }
  if (!input.alignAllowed) {
    return { point: input.wanted, guides: [] };
  }
  const candidates = input.start ? [...input.references, input.start] : input.references;
  const snapped = snapToAxes(input.wanted, candidates, input.tolerance);
  const point = new Coord(snapped.point.x, snapped.point.y);
  const guides = snapped.guides.filter((g) => Math.hypot(g.x2 - g.x1, g.y2 - g.y1) > 1e-6);
  return { point, guides };
}
