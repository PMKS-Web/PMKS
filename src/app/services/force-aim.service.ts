import { Injectable, inject } from '@angular/core';
import { pillWidthPx } from '../component/new-grid/canvas-pill/pill-width';
import { CanvasPill } from '../component/new-grid/canvas-affordances';
import { SnapGuide } from '../model/axis-snap';
import { Coord } from '../model/coord';
import { Force } from '../model/force';
import { forceFrameDirection } from '../model/force-frame';
import { AngleUnit, forceStates, radToDeg } from '../model/utils';
import { ActiveObjService } from './active-obj.service';
import { DragStateService } from './drag-state.service';
import { EditPermissionService } from './edit-permission.service';
import { NumberUnitParserService } from './number-unit-parser.service';
import { PlacementTargetService } from './placement-target.service';
import { SettingsService } from './settings.service';
import { SvgGridService } from './svg-grid.service';

/**
 * Live angle readout while a force is aimed, at creation or by dragging its
 * free handle. The angle is the force's own -- the one its Edit panel shows,
 * which a flipped force reads half a turn from its handle.
 *
 * Placed on the opposite side of the arrow from `computeForceLabelAt` (which
 * takes the upper side, or the right side of a plumb arrow) so the degree pill
 * never covers the force's name while dragging. Offset by the pill's projected
 * half-box along that normal so it clears the shaft at every bearing. No length:
 * a force's arrow is not its magnitude.
 */
export function computeForceAnglePill(
  anchor: Coord,
  handle: Coord,
  angleRad: number,
  opts: {
    angleUnit: AngleUnit;
    gap: number;
    halfHeight: number;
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
  if (ny < 0 || (Math.abs(ny) < 1e-9 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  nx = -nx;
  ny = -ny;
  const label = opts.nup.formatValueAndUnit(angleVal, opts.angleUnit);
  const offset =
    opts.gap + (Math.abs(nx) * opts.widthOf(label)) / 2 + Math.abs(ny) * opts.halfHeight;
  return {
    label,
    at: {
      x: (anchor.x + handle.x) / 2 + nx * offset,
      y: (anchor.y + handle.y) / 2 + ny * offset,
    },
  };
}

/**
 * Aiming a force's free handle: the new force being drawn, or an existing one
 * dragged by its arrowhead.
 *
 * Both gestures land the handle by one rule (`resolveForceHead`): level or plumb
 * when nearly so, with a guide, or a fifteen-degree step while Option is held.
 * Both show the force's angle beside the arrow while it is aimed.
 */
@Injectable({ providedIn: 'root' })
export class ForceAimService {
  private readonly placement = inject(PlacementTargetService);
  private readonly dragState = inject(DragStateService);
  private readonly active = inject(ActiveObjService);
  private readonly settings = inject(SettingsService);
  private readonly svgGrid = inject(SvgGridService);
  private readonly nup = inject(NumberUnitParserService);
  private readonly permission = inject(EditPermissionService);

  /** Where a force anchored at `anchor` lands its handle for this cursor. */
  landing(anchor: Coord, cursor: Coord, snapSuspended: boolean): Coord {
    return this.placement.snapForceHead(anchor, cursor, snapSuspended).point;
  }

  /** Point `force`'s free handle at `cursor`; answers the guides that explain where it landed. */
  aim(force: Force, cursor: Coord, snapSuspended: boolean): SnapGuide[] {
    if (force.locked) return [];
    const aimed = this.placement.snapForceHead(force.startCoord, cursor, snapSuspended);
    force.moveDirectionHandle(aimed.point);
    return aimed.guides;
  }

  /** Drag the selected force's arrowhead toward `cursor`. */
  aimSelected(cursor: Coord, snapSuspended: boolean): SnapGuide[] {
    return this.aim(this.active.selectedForce, cursor, snapSuspended);
  }

  /**
   * Re-aim whatever force the gesture holds, as Option goes down or up, or
   * the ghost as the cursor moves. Undefined when nothing is held yet -- a
   * key alone must not move a force outside the history -- or when the pose
   * forbids the drag.
   */
  aimHeld(
    ghost: Force | undefined,
    cursor: Coord,
    snapSuspended: boolean
  ): SnapGuide[] | undefined {
    const force = this.aimed(ghost);
    if (!force || force.locked || (force !== ghost && !this.permission.may('drag')))
      return undefined;
    return this.aim(force, cursor, snapSuspended);
  }

  /**
   * The force being aimed right now: the ghost while one is drawn, or the
   * selected force once a drag of its arrowhead has begun to move it.
   */
  aimed(ghost: Force | undefined): Force | undefined {
    if (this.dragState.force === forceStates.creating) return ghost;
    if (this.dragState.force === forceStates.draggingEnd && this.dragState.hasModified)
      return this.active.selectedForce;
    return undefined;
  }

  /** Whether a force's handle is being aimed, so Option pressed now should re-aim it. */
  get aiming(): boolean {
    return (
      this.dragState.force === forceStates.creating ||
      this.dragState.force === forceStates.draggingEnd
    );
  }

  /** The angle readout beside the force being aimed, if one is. */
  pill(ghost: Force | undefined): CanvasPill | undefined {
    const force = this.aimed(ghost);
    if (!force) return undefined;
    return computeForceAnglePill(force.startCoord, force.endCoord, forceFrameDirection(force), {
      angleUnit: this.settings.angleUnit.getValue(),
      gap: 0.1 * this.settings.forceScale + this.svgGrid.scaleWithZoom(10),
      halfHeight: this.svgGrid.scaleWithZoom(11),
      widthOf: (label) => this.svgGrid.scaleWithZoom(pillWidthPx(label)),
      nup: this.nup,
    });
  }
}
