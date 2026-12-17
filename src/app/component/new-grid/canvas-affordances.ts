import { Coord } from '../../model/coord';
import { Cylinder, cylinderSizeOf, cylinderSpanRange } from '../../model/cylinder';
import {
  eligibleSlotCarriers,
  resolveSlotDropTarget,
  SlotDropCandidate,
} from '../../model/drop-target';
import { holdChips } from '../../model/hold-chips';
import { pillWidthPx } from './canvas-pill/pill-width';
import { Joint, PrisJoint, RealJoint, RevJoint } from '../../model/joint';
import { barHalfWidth } from '../../model/joint-marks';
import type { SvgGridService } from '../../services/svg-grid.service';
import { Link, RealLink } from '../../model/link';
import { derivedCenterOfMass } from '../../model/link-body';
import { heldBars, heldBarsReaching } from '../../model/link-holds';
import { AngleUnit, LengthUnit, gridStates, radToDeg } from '../../model/utils';
import type { SettingsService } from '../../services/settings.service';
import { MechanismService } from '../../services/mechanism.service';
import { NumberUnitParserService } from '../../services/number-unit-parser.service';

export type ArmedCanvasTool =
  'addLink' | 'addCylinder' | 'attachLink' | 'attachCylinder' | 'placeInSlot';

export interface CanvasPill {
  label: string;
  at: { x: number; y: number };
}

export interface LinkEditEndpoints {
  anchor: Joint;
  moving: Joint;
  radius: number;
  pillOffset: number;
}

export interface HeldChip {
  id: string;
  hold: string;
  x: number;
  y: number;
  text: string;
  w: number;
}

/** Which panel-armed canvas tool is currently active, if any. */
export function resolveArmedCanvasTool(
  grid: gridStates,
  isCreatingLink: boolean,
  panelTool?: ArmedCanvasTool
): ArmedCanvasTool | undefined {
  if (grid === gridStates.placeInSlot) return 'placeInSlot';
  if (grid === gridStates.pickLinkStart) return 'addLink';
  if (grid === gridStates.pickCylinderStart) return 'addCylinder';
  if (isCreatingLink && (panelTool === 'addLink' || panelTool === 'attachLink')) {
    return panelTool;
  }
  if (
    grid === gridStates.createCylinder &&
    (panelTool === 'addCylinder' || panelTool === 'attachCylinder')
  ) {
    return panelTool;
  }
  return undefined;
}

/** Live length and angle readout while placing a new link or cylinder. */
export function computeCreationDimensionPill(
  from: Coord | undefined,
  to: Coord,
  opts: {
    angleUnit: AngleUnit;
    lengthUnit: LengthUnit;
    drawingScale: number;
    zoomOffset: number;
    nup: Pick<NumberUnitParserService, 'formatModelLength' | 'formatValueAndUnit'>;
  }
): CanvasPill | undefined {
  if (!from) return undefined;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const span = Math.hypot(dx, dy);
  if (span < 1e-6) return undefined;
  const angleRad = Math.atan2(dy, dx);
  const angleVal = opts.angleUnit === AngleUnit.DEGREE ? radToDeg(angleRad) : angleRad;
  const lengthLabel = opts.nup.formatModelLength(span, opts.lengthUnit);
  const angleLabel = opts.nup.formatValueAndUnit(angleVal, opts.angleUnit);
  let nx = -dy / span;
  let ny = dx / span;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const offset = barHalfWidth(opts.drawingScale) + opts.zoomOffset;
  return {
    label: `${lengthLabel} · ${angleLabel}`,
    at: {
      x: (from.x + to.x) / 2 + nx * offset,
      y: (from.y + to.y) / 2 + ny * offset,
    },
  };
}

/**
 * Live angle readout while a force is aimed, at creation or by dragging its
 * free handle. The angle is the force's own -- the one its Edit panel shows,
 * which a flipped force reads half a turn from its handle -- and it sits beside
 * the arrow's middle on the side away from the floor, as the link readout does.
 * Stepped off by half its own width as well when the arrow stands upright, or a
 * plumb arrow runs through the middle of its own label. No length: a force's
 * arrow is not its magnitude.
 */
export function computeForceAnglePill(
  anchor: Coord,
  handle: Coord,
  angleRad: number,
  opts: {
    angleUnit: AngleUnit;
    zoomOffset: number;
    /** A label's width in model units at the current zoom. */
    widthOf: (label: string) => number;
    nup: Pick<NumberUnitParserService, 'formatValueAndUnit'>;
  }
): CanvasPill | undefined {
  const dx = handle.x - anchor.x;
  const dy = handle.y - anchor.y;
  const span = Math.hypot(dx, dy);
  if (span < 1e-6) return undefined;
  const angleVal = opts.angleUnit === AngleUnit.DEGREE ? radToDeg(angleRad) : angleRad;
  let nx = -dy / span;
  let ny = dx / span;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  const label = opts.nup.formatValueAndUnit(angleVal, opts.angleUnit);
  const offset = opts.zoomOffset + (Math.abs(nx) * opts.widthOf(label)) / 2;
  return {
    label,
    at: {
      x: (anchor.x + handle.x) / 2 + nx * offset,
      y: (anchor.y + handle.y) / 2 + ny * offset,
    },
  };
}

/** What the slot hint says: a click while Place in Slot is armed, a release during a drag. */
export function slotDropLabel(placing: boolean, bodyName: string): string {
  return placing
    ? `Click to place in slot on ${bodyName}`
    : `Release to place in slot on ${bodyName}`;
}

/**
 * Inline hint pill whenever a drag or Place-in-Slot cursor is over a valid slot
 * carrier, set beside the bar rather than on it.
 *
 * It used to sit a fixed distance straight below the slot point, which clears
 * a level bar and lands squarely on a steep one: over a vertical link the pill
 * covered the very bar it named. Now it steps off the bar along the bar's own
 * normal -- above a level bar, to the right of an upright one -- by the bar's
 * half width, a gap, and however much of the pill's box lies along that normal.
 *
 * Both sides are tried, because the preferred one can be under a panel: beside
 * a bar near the right edge, the clamp that keeps the pill on the free canvas
 * pushed it straight back across the bar and onto the next link's name. The
 * side the clamp has to move less is the one that stays where it was put.
 */
export function computeSlotDropPill(
  slot: SlotDropCandidate | undefined,
  placing: boolean,
  draggingJoint: boolean,
  nameOf: (carrier: Link) => string,
  size: {
    zoom: Pick<SvgGridService, 'scaleWithZoom'>;
    drawingScale: number;
    clamp?: (pill: CanvasPill) => CanvasPill;
  }
): CanvasPill | undefined {
  if (!slot) return undefined;
  if (!placing && !draggingJoint) return undefined;
  const label = slotDropLabel(placing, nameOf(slot.carrier));
  const room = {
    clearance: barHalfWidth(size.drawingScale) + size.zoom.scaleWithZoom(8),
    halfWidth: size.zoom.scaleWithZoom(pillWidthPx(label)) / 2,
    halfHeight: size.zoom.scaleWithZoom(12),
  };
  const dx = slot.b.x - slot.a.x;
  const dy = slot.b.y - slot.a.y;
  const span = Math.hypot(dx, dy);
  let nx = span > 1e-9 ? -dy / span : 0;
  let ny = span > 1e-9 ? dx / span : 1;
  // Up the screen (the drawing is y-up), or to the right of an upright bar.
  if (ny < -1e-6 || (Math.abs(ny) <= 1e-6 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const along = room.clearance + Math.abs(nx) * room.halfWidth + Math.abs(ny) * room.halfHeight;
  const clamp = size.clamp ?? ((pill: CanvasPill) => pill);
  const sides = [1, -1].map((side) => {
    const placed = { x: slot.x + side * nx * along, y: slot.y + side * ny * along };
    const kept = clamp({ label, at: placed });
    return { pill: kept, pushed: Math.hypot(kept.at.x - placed.x, kept.at.y - placed.y) };
  });
  return sides[1].pushed + 1e-6 < sides[0].pushed ? sides[1].pill : sides[0].pill;
}

/**
 * Which endpoint stays fixed and which one moves when editing a binary link's
 * length or angle from the Edit panel — mirrors `EditPanelComponent.resolveNewLink`.
 */
export function computeLinkEditEndpoints(opts: {
  activeType: string;
  showLinkAngleOverlay: number;
  showLinkLengthOverlay: number;
  overlayValueLocked: (which: 'length' | 'angle') => boolean;
  selectedLink: Link | undefined;
  isCylinder: boolean;
  frozenIds: Set<string>;
  drawingScale: number;
  pillOffset: number;
  /** The ends a pointed-at Distance to Joints row would fix and move (`distanceRowEnds`). */
  distanceEnds?: { anchor: Joint; moving: Joint };
}): LinkEditEndpoints | undefined {
  if (opts.activeType === 'Joint' && opts.distanceEnds) {
    return { ...opts.distanceEnds, radius: 0.24 * opts.drawingScale, pillOffset: opts.pillOffset };
  }
  if (opts.activeType !== 'Link') return undefined;
  const which =
    opts.showLinkAngleOverlay === -1
      ? 'angle'
      : opts.showLinkLengthOverlay === -1
        ? 'length'
        : undefined;
  if (!which || opts.overlayValueLocked(which)) return undefined;
  const link = opts.selectedLink;
  if (!(link instanceof RealLink) || link.joints.length !== 2 || opts.isCylinder) return undefined;
  const joints = link.joints;
  const held = (at: number) => opts.frozenIds.has(joints[at]!.id);
  if (held(0) && held(1)) return undefined;
  const grounded = (at: number) => (joints[at] as RevJoint).ground;
  const anchorIdx = held(0) ? 0 : held(1) ? 1 : grounded(1) ? 1 : 0;
  const movingIdx = anchorIdx === 0 ? 1 : 0;
  return {
    anchor: joints[anchorIdx]!,
    moving: joints[movingIdx]!,
    radius: 0.24 * opts.drawingScale,
    pillOffset: opts.pillOffset,
  };
}

/** Build the held-value chips shown on the canvas for fixed length/angle bars. */
export function buildHeldChips(opts: {
  links: Link[];
  cylinders: ReturnType<MechanismService['sealedStructures']>;
  isLocked: (link: Link) => boolean;
  isChipShown: (link: Link) => boolean;
  lengthUnit: LengthUnit;
  angleUnit: AngleUnit;
  nup: Pick<NumberUnitParserService, 'formatModelLength' | 'formatValueAndUnit' | 'convertAngle'>;
  pillWidth: (text: string, locked: boolean) => number;
  lengthLabelAt: (x1: number, y1: number, x2: number, y2: number) => { x: number; y: number };
  angleLabelAt: (x1: number, y1: number, x2: number, y2: number) => { x: number; y: number };
  lengthChipPlace: (link: Link, w: number) => { x: number; y: number } | undefined;
}): HeldChip[] {
  const chips: HeldChip[] = [];
  for (const { id, link, hold, a, b } of holdChips(opts.links, opts.cylinders)) {
    if (opts.isLocked(link) || !opts.isChipShown(link)) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const text =
      hold === 'length'
        ? opts.nup.formatModelLength(Math.hypot(dx, dy) || 1, opts.lengthUnit)
        : opts.nup.formatValueAndUnit(
            opts.nup.convertAngle(
              (Math.atan2(dy, dx) * 180) / Math.PI,
              AngleUnit.DEGREE,
              opts.angleUnit
            ),
            opts.angleUnit
          );
    const w = opts.pillWidth(text, true);
    const at =
      hold === 'length'
        ? opts.lengthLabelAt(a.x, a.y, b.x, b.y)
        : opts.angleLabelAt(a.x, a.y, b.x, b.y);
    const { x, y } = (hold === 'length' && opts.lengthChipPlace(link, w)) || at;
    chips.push({ id, hold, x, y, text, w });
  }
  // When both length and angle are fixed on the same bar, push the angle chip
  // cleanly away if its pill bounding box touches the length chip.
  for (const ang of chips) {
    if (ang.hold !== 'angle') continue;
    const len = chips.find((c) => c.id === ang.id && c.hold === 'length');
    if (!len) continue;
    const px = ang.w / pillWidthPx(ang.text, true);
    const minY = 28 * px;
    const minX = (len.w + ang.w) / 2 + 6 * px;
    if (Math.abs(ang.x - len.x) < minX && Math.abs(ang.y - len.y) < minY) {
      ang.y = ang.y <= len.y ? len.y - minY : len.y + minY;
    }
  }
  return chips;
}

export interface ArmedCanvasClickHost {
  gridState: gridStates;
  lastLeftClick: unknown;
  placeInSlotSource: RealJoint | undefined;
  slotCandidate: SlotDropCandidate | undefined;
  slotDropRadius: () => number;
  isCylinderMemberLink: (link: RealLink) => boolean;
  snapToGrid: (pos: Coord, bypass: boolean) => Coord;
  snapStartPoint?: (pos: Coord, bypass: boolean) => Coord;
  attachRefusal: (joint: RealJoint) => { code: string; long: string } | undefined;
  refuse: (code: string, message: string) => void;
  selectObj: (obj: RealJoint | RealLink) => void;
  startLinkFromJoint: (joint: RealJoint) => void;
  startLinkFromLink: (link: RealLink, at: Coord) => void;
  startLinkFromGrid: (at: Coord) => void;
  startCylinderAt: (
    start: Coord,
    atJoint: RealJoint | undefined,
    onLink: RealLink | undefined
  ) => void;
  keepCreatingThroughRelease: () => void;
  commitSlotPlacement: (source: RealJoint, slot: SlotDropCandidate) => void;
  mechanismSrv: Pick<MechanismService, 'links' | 'sealedStructures'>;
}

/**
 * Handles the first click of armed panel tools (`pickLinkStart`,
 * `pickCylinderStart`) and the target click of `placeInSlot`.
 * Returns true if the click was consumed.
 */
export function handleArmedCanvasClick(
  host: ArmedCanvasClickHost,
  mousePosInSvg: Coord,
  altKey: boolean
): boolean {
  if (host.gridState === gridStates.pickLinkStart) {
    if (host.lastLeftClick instanceof RealJoint) {
      const closed = host.attachRefusal(host.lastLeftClick);
      if (closed) {
        host.refuse(closed.code, closed.long);
        host.keepCreatingThroughRelease();
        return true;
      }
      host.selectObj(host.lastLeftClick);
      host.startLinkFromJoint(host.lastLeftClick);
    } else if (
      host.lastLeftClick instanceof RealLink &&
      !host.isCylinderMemberLink(host.lastLeftClick)
    ) {
      host.selectObj(host.lastLeftClick);
      host.startLinkFromLink(host.lastLeftClick, new Coord(mousePosInSvg.x, mousePosInSvg.y));
    } else {
      const onGrid = (host.snapStartPoint ?? host.snapToGrid)(mousePosInSvg, altKey);
      host.startLinkFromGrid(new Coord(onGrid.x, onGrid.y));
    }
    host.keepCreatingThroughRelease();
    return true;
  }

  if (host.gridState === gridStates.pickCylinderStart) {
    if (host.lastLeftClick instanceof RealJoint) {
      const closed = host.attachRefusal(host.lastLeftClick);
      if (closed) {
        host.refuse(closed.code, closed.long);
        host.keepCreatingThroughRelease();
        return true;
      }
      host.selectObj(host.lastLeftClick);
      host.startCylinderAt(
        new Coord(host.lastLeftClick.x, host.lastLeftClick.y),
        host.lastLeftClick,
        undefined
      );
    } else if (
      host.lastLeftClick instanceof RealLink &&
      !host.isCylinderMemberLink(host.lastLeftClick)
    ) {
      host.startCylinderAt(host.snapToGrid(mousePosInSvg, altKey), undefined, host.lastLeftClick);
    } else {
      host.startCylinderAt(
        (host.snapStartPoint ?? host.snapToGrid)(mousePosInSvg, altKey),
        undefined,
        undefined
      );
    }
    host.keepCreatingThroughRelease();
    return true;
  }

  if (host.gridState === gridStates.placeInSlot) {
    const source = host.placeInSlotSource;
    const slot =
      host.slotCandidate ??
      (source
        ? resolveSlotDropTarget(
            source,
            mousePosInSvg.x,
            mousePosInSvg.y,
            eligibleSlotCarriers(
              source,
              host.mechanismSrv.links,
              host.mechanismSrv.sealedStructures()
            ),
            host.slotDropRadius() * 1.6,
            host.mechanismSrv.sealedStructures()
          )
        : undefined);
    if (!source || !slot) {
      host.keepCreatingThroughRelease();
      host.refuse(
        'slot.pick-link',
        'Click another link to place this joint in a slot, or press Esc to cancel.'
      );
      return true;
    }
    host.commitSlotPlacement(source, slot);
    return true;
  }

  return false;
}

export interface SegmentPoints {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function svgPerpendicularEndCap(
  pts: SegmentPoints,
  atEnd: 1 | 2,
  drawingScale: number
): string {
  const length = drawingScale / 7;
  const m1 = (pts.y2 - pts.y1) / (pts.x2 - pts.x1);
  const angle = Math.atan(-1 / m1);
  const cx = atEnd === 1 ? pts.x1 : pts.x2;
  const cy = atEnd === 1 ? pts.y1 : pts.y2;
  const dx = length * Math.cos(angle);
  const dy = length * Math.sin(angle);
  return 'M' + (cx + dx) + ' ' + (cy + dy) + ' L' + (cx - dx) + ' ' + (cy - dy);
}

export function svgPrimaryAxisSegment(
  pts: SegmentPoints,
  reach: { toGap: number; fromGap: number; length: number },
  half: 1 | 2
): string {
  if (reach.length < 1e-9) return '';
  const ux = (pts.x2 - pts.x1) / reach.length;
  const uy = (pts.y2 - pts.y1) / reach.length;
  if (half === 1) {
    return (
      'M' +
      pts.x1 +
      ' ' +
      pts.y1 +
      ' L' +
      (pts.x1 + ux * reach.toGap) +
      ' ' +
      (pts.y1 + uy * reach.toGap)
    );
  }
  return (
    'M' +
    (pts.x1 + ux * reach.fromGap) +
    ' ' +
    (pts.y1 + uy * reach.fromGap) +
    ' L' +
    pts.x2 +
    ' ' +
    pts.y2
  );
}

export function svgAngleOverlayLines(pts: SegmentPoints, drawingScale: number): string {
  const lengthOfIndicator = drawingScale * 2;
  const angle = Math.atan2(pts.y2 - pts.y1, pts.x2 - pts.x1);
  const length = Math.hypot(pts.x2 - pts.x1, pts.y2 - pts.y1);
  const x3 = pts.x1 + length * Math.cos(angle);
  const y3 = pts.y1 + length * Math.sin(angle);
  const x4 = pts.x1 + lengthOfIndicator;
  return (
    'M' +
    x3 +
    ' ' +
    y3 +
    ' L' +
    pts.x1 +
    ' ' +
    pts.y1 +
    ' M' +
    pts.x1 +
    ' ' +
    pts.y1 +
    ' L' +
    x4 +
    ' ' +
    pts.y1
  );
}

export function svgAngleOverlayArc(pts: SegmentPoints, drawingScale: number): string {
  const r = drawingScale * 1.8;
  const angle = Math.atan2(pts.y2 - pts.y1, pts.x2 - pts.x1);
  const x3 = pts.x1 + r * Math.cos(angle);
  const y3 = pts.y1 + r * Math.sin(angle);
  const x4 = pts.x1 + r;
  const sweepFlag = angle > 0 ? 1 : 0;
  return ' M' + x4 + ' ' + pts.y1 + ' A' + r + ' ' + r + ' 90 0 ' + sweepFlag + ' ' + x3 + ' ' + y3;
}

export function svgAngleOverlayTextPos(
  pts: SegmentPoints,
  drawingScale: number
): { x: number; y: number } {
  const r = drawingScale * 2;
  const midAngle = Math.atan2(pts.y2 - pts.y1, pts.x2 - pts.x1) / 2;
  return { x: pts.x1 + r * Math.cos(midAngle), y: pts.y1 + r * Math.sin(midAngle) };
}

export function computeForceLabelAt(
  start: { x: number; y: number },
  end: { x: number; y: number },
  forceScale: number
): { x: number; y: number } {
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const span = Math.hypot(dx, dy);
  let nx = span > 1e-9 ? -dy / span : 0;
  let ny = span > 1e-9 ? dx / span : 1;
  if (ny < 0 || (Math.abs(ny) < 1e-9 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  const clear = 0.5 * forceScale;
  return { x: mx + nx * clear, y: my + ny * clear };
}

export type HoldGuide =
  | { kind: 'arc'; cx: number; cy: number; r: number }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number };

export function computeHoldGuide(opts: {
  joint: RealJoint;
  links: Link[];
  joints: Joint[];
  cylinders: ReturnType<MechanismService['sealedStructures']>;
  isHoldAnchor: (joint: RealJoint) => boolean;
  drawingScale: number;
}): HoldGuide | undefined {
  const bars = heldBars(opts.links, opts.cylinders);
  const at = bars.filter((bar) => bar.a === opts.joint.id || bar.b === opts.joint.id);
  if (heldBarsReaching(opts.joint, opts.links, opts.cylinders).length !== 1 || at.length !== 1) {
    return undefined;
  }
  const bar = at[0];
  const other = opts.joints.find((end) => end.id === (bar.a === opts.joint.id ? bar.b : bar.a));
  if (!(other instanceof RealJoint) || !opts.isHoldAnchor(other)) return undefined;
  if (bar.hold === 'length') {
    return {
      kind: 'arc',
      cx: other.x,
      cy: other.y,
      r: Math.hypot(opts.joint.x - other.x, opts.joint.y - other.y),
    };
  }
  const reach = 50 * opts.drawingScale;
  const dx = Math.cos(bar.angle) * reach;
  const dy = Math.sin(bar.angle) * reach;
  return {
    kind: 'line',
    x1: other.x - dx,
    y1: other.y - dy,
    x2: other.x + dx,
    y2: other.y + dy,
  };
}

export function computeCylinderRange(
  sealed: Cylinder | undefined,
  cylinderObjectScale: number
): { from: Coord; to: Coord; at: Coord; label: string } | undefined {
  if (!sealed) return undefined;
  const r = 0.15 * cylinderObjectScale;
  const size = cylinderSizeOf(sealed, r);
  if (!(size.stroke > 0)) return undefined;
  const { mountA, mountB } = sealed;
  const span = Math.hypot(mountB.x - mountA.x, mountB.y - mountA.y);
  if (!(span > 1e-9)) return undefined;
  const ux = (mountB.x - mountA.x) / span;
  const uy = (mountB.y - mountA.y) / span;
  const at = (along: number) => new Coord(mountA.x + along * ux, mountA.y + along * uy);
  const ends = cylinderSpanRange({ barrel: size.barrelLength, rod: size.rodLength }, r);
  return {
    from: at(ends.retracted),
    to: at(ends.extended),
    at: at(span),
    label: `${Math.round(size.start * 1000) / 10}%`,
  };
}

export function computeSlotAngleGuide(
  slider: PrisJoint | undefined,
  drawingScale: number,
  angleUnit: AngleUnit,
  nup: Pick<NumberUnitParserService, 'formatValueAndUnit' | 'convertAngle'>
):
  { at: Coord; axis: Coord; along: Coord; arc: string; label: string; labelAt: Coord } | undefined {
  if (!slider || !slider.ground) return undefined;
  const radius = 1.8 * drawingScale;
  const angle = slider.slotAngle;
  const at = new Coord(slider.x, slider.y);
  const axis = new Coord(at.x + radius, at.y);
  const along = new Coord(at.x + radius * Math.cos(angle), at.y + radius * Math.sin(angle));
  const swept = Math.atan2(Math.sin(angle), Math.cos(angle));
  const arcRadius = radius * 0.62;
  const arcEnd = new Coord(at.x + arcRadius * Math.cos(swept), at.y + arcRadius * Math.sin(swept));
  const sweepFlag = swept >= 0 ? 1 : 0;
  const arc =
    `M ${at.x + arcRadius} ${at.y} ` +
    `A ${arcRadius} ${arcRadius} 0 0 ${sweepFlag} ${arcEnd.x} ${arcEnd.y}`;
  const halfway = swept / 2;
  const labelRadius = arcRadius + 0.16 * drawingScale;
  return {
    at,
    axis,
    along,
    arc,
    label: nup.formatValueAndUnit(
      nup.convertAngle((swept * 180) / Math.PI, AngleUnit.DEGREE, angleUnit),
      angleUnit
    ),
    labelAt: new Coord(
      at.x + labelRadius * Math.cos(halfway),
      at.y + labelRadius * Math.sin(halfway)
    ),
  };
}

export function computeHairlineReach(
  pts: SegmentPoints,
  onBar: { center: { x: number; y: number }; halfGap: number } | undefined
): { toGap: number; fromGap: number; length: number } {
  const length = Math.hypot(pts.x2 - pts.x1, pts.y2 - pts.y1);
  if (!onBar || length < 1e-9) {
    return { toGap: length / 3, fromGap: (2 * length) / 3, length };
  }
  const along =
    ((onBar.center.x - pts.x1) * (pts.x2 - pts.x1) +
      (onBar.center.y - pts.y1) * (pts.y2 - pts.y1)) /
    length;
  return {
    toGap: Math.max(0, along - onBar.halfGap),
    fromGap: Math.min(length, along + onBar.halfGap),
    length,
  };
}

export function snapComPointToJointLines(
  link: RealLink,
  pos: Coord,
  snapRadius: number
): { x: number; y: number } {
  const joints = link.joints;
  let best: { x: number; y: number } | undefined;
  let bestDist = snapRadius;
  const centroid = derivedCenterOfMass(link);
  if (Math.hypot(pos.x - centroid.x, pos.y - centroid.y) < bestDist) {
    return centroid;
  }
  for (let i = 0; i < joints.length; i++) {
    for (let j = i + 1; j < joints.length; j++) {
      const a = joints[i];
      const b = joints[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSq = dx * dx + dy * dy;
      if (!(lengthSq > 0)) continue;
      const t = Math.max(0, Math.min(1, ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / lengthSq));
      const proj = { x: a.x + t * dx, y: a.y + t * dy };
      const dist = Math.hypot(pos.x - proj.x, pos.y - proj.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = proj;
      }
    }
  }
  return best ?? pos;
}

export interface ComMeasureSpec {
  mode: 'axis' | 'origin';
  axis: 'x' | 'y';
  com: { x: number; y: number };
  origin: { x: number; y: number };
}

export function computeComMeasureLine(m: ComMeasureSpec): {
  from: { x: number; y: number };
  to: { x: number; y: number };
} {
  if (m.mode === 'axis') {
    const to = m.axis === 'x' ? { x: 0, y: m.com.y } : { x: m.com.x, y: 0 };
    return { from: { x: m.com.x, y: m.com.y }, to };
  }
  const to = m.axis === 'x' ? { x: m.com.x, y: m.origin.y } : { x: m.origin.x, y: m.com.y };
  return { from: m.origin, to };
}

export function computeComMeasureCaps(m: ComMeasureSpec, drawingScale: number): string {
  const { from, to } = computeComMeasureLine(m);
  const t = drawingScale / 7;
  return m.axis === 'x'
    ? `M${from.x} ${from.y - t} L${from.x} ${from.y + t} M${to.x} ${to.y - t} L${to.x} ${to.y + t}`
    : `M${from.x - t} ${from.y} L${from.x + t} ${from.y} M${to.x - t} ${to.y} L${to.x + t} ${to.y}`;
}

/** The slot this bar carries, if it is a plain bar carrying one. */
export function slotCarriedBy(link: Link, joints: readonly Joint[]): PrisJoint | undefined {
  if ((link.joints?.length ?? 0) !== 2) return undefined;
  return joints.find(
    (joint): joint is PrisJoint =>
      joint instanceof PrisJoint &&
      joint.carrier?.id === link.id &&
      !!joint.slotJointA &&
      !!joint.slotJointB
  );
}

/** Distance from point (px, py) to line segment AB. */
function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (!(lenSq > 1e-12)) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pointInTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Keep grid axis numbers off mechanism geometry (joints, ground/input symbols,
 * slider guide rails, link bodies and plate interiors, and force arrows) so
 * reference ticks never collide with parts.
 */
export function isAxisNumberClear(
  mx: number,
  my: number,
  joints: readonly { x: number; y: number; angle?: number }[],
  links: readonly { joints: readonly { x: number; y: number }[] }[],
  forces: readonly { startCoord: { x: number; y: number }; endCoord: { x: number; y: number } }[],
  clearance: number,
  drawingScale = 1
): boolean {
  const jointClear = clearance * 1.35;
  const railHalf = drawingScale * 1.65;
  for (const joint of joints) {
    if (Math.hypot(mx - joint.x, my - joint.y) < jointClear) return false;
    if (joint instanceof PrisJoint) {
      const rad = joint.angle_rad;
      const dx = Math.cos(rad) * railHalf;
      const dy = Math.sin(rad) * railHalf;
      if (
        pointToSegmentDist(mx, my, joint.x - dx, joint.y - dy, joint.x + dx, joint.y + dy) <
        clearance * 1.4
      ) {
        return false;
      }
    }
  }
  for (const link of links) {
    const pts = link.joints;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        if (pointToSegmentDist(mx, my, pts[i].x, pts[i].y, pts[j].x, pts[j].y) < clearance) {
          return false;
        }
      }
    }
    if (pts.length >= 3) {
      for (let i = 0; i < pts.length - 2; i++) {
        for (let j = i + 1; j < pts.length - 1; j++) {
          for (let k = j + 1; k < pts.length; k++) {
            if (
              pointInTriangle(mx, my, pts[i].x, pts[i].y, pts[j].x, pts[j].y, pts[k].x, pts[k].y)
            ) {
              return false;
            }
          }
        }
      }
    }
  }
  for (const force of forces) {
    if (
      pointToSegmentDist(
        mx,
        my,
        force.startCoord.x,
        force.startCoord.y,
        force.endCoord.x,
        force.endCoord.y
      ) < clearance
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Clamp a canvas-anchored pill so it never slides beneath open side drawers,
 * top tabs, or bottom docks.
 */
export function clampPillToFreeCanvas(
  pill: CanvasPill | undefined,
  pillWidthModel: number,
  viewBoxMinX: number,
  viewBoxMinY: number,
  zoom: number,
  free: { x: number; y: number; width: number; height: number }
): CanvasPill | undefined {
  if (!pill || !(zoom > 0) || !(free.width > 0) || !(free.height > 0)) return pill;
  const halfPx = (pillWidthModel * zoom) / 2 + 12;
  const minScreenX = free.x + halfPx;
  const maxScreenX = free.x + free.width - halfPx;
  const minScreenY = free.y + 22;
  const maxScreenY = free.y + free.height - 22;
  const sx = (pill.at.x - viewBoxMinX) * zoom;
  const sy = (-pill.at.y - viewBoxMinY) * zoom;
  const clampedX =
    minScreenX <= maxScreenX
      ? Math.max(minScreenX, Math.min(maxScreenX, sx))
      : free.x + free.width / 2;
  const clampedY =
    minScreenY <= maxScreenY
      ? Math.max(minScreenY, Math.min(maxScreenY, sy))
      : free.y + free.height / 2;
  return {
    label: pill.label,
    at: {
      x: viewBoxMinX + clampedX / zoom,
      y: -(viewBoxMinY + clampedY / zoom),
    },
  };
}

/**
 * Truncate very long auto-concatenated link IDs (e.g. 10+ joint plates like
 * "ABHKLMNOPQ") on the canvas so labels never overrun pins, while leaving
 * named links (with spaces) and 2–9 joint IDs like "eghidjkl" intact.
 */
export function displayCanvasLinkName(name: string): string {
  if (name.length > 9 && (/^[A-Z]+$/.test(name) || /^[a-z]+$/.test(name))) {
    return `${name.slice(0, 6)}…`;
  }
  return name;
}

export function canvasLinkTagKey(
  mechanism: MechanismService,
  settings: SettingsService,
  pointerDown: boolean,
  takesSpace: (link: Link) => boolean
): string {
  const bodies = mechanism
    .getLinks()
    .map(
      (link) =>
        `${link.id}:${mechanism.visibleBodyName(link)}:${mechanism.isPartInert(link) ? 1 : 0}` +
        `${takesSpace(link) ? 1 : 0}`
    )
    .join('|');
  return [
    mechanism.poseRevision,
    mechanism.solveRevision,
    mechanism.drawingRevision,
    settings.forceScale,
    settings.drawingScale,
    settings.drawingZoom,
    settings.drawingStyle.value,
    settings.isShowCOM.value,
    settings.isShowID.value,
    pointerDown,
    bodies,
  ].join('/');
}
