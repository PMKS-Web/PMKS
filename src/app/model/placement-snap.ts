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
  let point = new Coord(snapped.point.x, snapped.point.y);
  let guides = snapped.guides;
  if (
    input.start &&
    Math.hypot(point.x - input.start.x, point.y - input.start.y) <= 1e-6 &&
    Math.hypot(input.wanted.x - input.start.x, input.wanted.y - input.start.y) > 1e-6
  ) {
    // Both axes snapped onto the start point (e.g. a short move with grid snap
    // off): keep only the axis closer to the pointer so the new part keeps a
    // nonzero length instead of collapsing onto its start.
    const snapX =
      Math.abs(input.wanted.x - input.start.x) <= Math.abs(input.wanted.y - input.start.y);
    point = snapX
      ? new Coord(input.start.x, input.wanted.y)
      : new Coord(input.wanted.x, input.start.y);
    const kept = snapped.guides.find((g) =>
      snapX ? g.x1 === g.x2 && g.y1 !== g.y2 : g.y1 === g.y2 && g.x1 !== g.x2
    );
    guides = kept
      ? [{ x1: point.x, y1: point.y, x2: kept.x2, y2: kept.y2 }]
      : [{ x1: point.x, y1: point.y, x2: input.start.x, y2: input.start.y }];
  }
  guides = guides.filter((g) => Math.hypot(g.x2 - g.x1, g.y2 - g.y1) > 1e-6);
  return { point, guides };
}

export interface ForceHeadInput {
  /** The force's application point, which the arrowhead turns around. */
  anchor: Coord;
  /** Where the cursor puts the arrowhead. */
  wanted: Coord;
  /** Axis-snap tolerance in model units. */
  tolerance: number;
  /** How far, in model units, a guide runs past each end of the arrow. */
  overshoot: number;
  /** Whether Snap to Alignment is active (setting enabled and Option not held). */
  alignAllowed: boolean;
  /** Whether Option/Alt is held, which asks for a fifteen-degree bearing instead. */
  snapSuspended: boolean;
}

/**
 * Where a force's free handle lands while it is aimed, at creation or in a drag.
 *
 * A force has no length worth squaring against other joints: its magnitude is
 * typed, and only its direction is drawn. So it squares against its own
 * application point alone -- level or plumb when nearly so -- and Option asks
 * for a fifteen-degree bearing, exactly as it does for a new link. The guide
 * runs past both ends of the arrow, because the arrow itself covers the stretch
 * between them.
 */
export function resolveForceHead(input: ForceHeadInput): CreationPlacement {
  const { anchor, wanted } = input;
  if (input.snapSuspended) return { point: placementBearing(anchor, wanted, true), guides: [] };
  const dx = wanted.x - anchor.x;
  const dy = wanted.y - anchor.y;
  if (!input.alignAllowed || Math.hypot(dx, dy) < 1e-6) return { point: wanted, guides: [] };
  const plumb = Math.abs(dx) < input.tolerance && Math.abs(dx) <= Math.abs(dy);
  const level = !plumb && Math.abs(dy) < input.tolerance;
  if (!plumb && !level) return { point: wanted, guides: [] };
  const point = plumb ? new Coord(anchor.x, wanted.y) : new Coord(wanted.x, anchor.y);
  const span = Math.hypot(point.x - anchor.x, point.y - anchor.y);
  const ux = (point.x - anchor.x) / span;
  const uy = (point.y - anchor.y) / span;
  const guide: SnapGuide = {
    x1: anchor.x - ux * input.overshoot,
    y1: anchor.y - uy * input.overshoot,
    x2: point.x + ux * input.overshoot,
    y2: point.y + uy * input.overshoot,
  };
  return { point, guides: [guide] };
}
