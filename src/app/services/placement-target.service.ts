import { Injectable, inject } from '@angular/core';
import { snapToAxes } from '../model/axis-snap';
import { Coord } from '../model/coord';
import { Cylinder, cylinderJoints } from '../model/cylinder';
import { Joint, PrisJoint, RealJoint } from '../model/joint';
import { Link, RealLink } from '../model/link';
import {
  CreationPlacement,
  jointBearingSnap,
  resolveCreationPlacement,
  resolveForceHead,
} from '../model/placement-snap';
import { MechanismService } from './mechanism.service';
import { SettingsService } from './settings.service';
import { SvgGridService } from './svg-grid.service';

@Injectable({ providedIn: 'root' })
export class PlacementTargetService {
  private readonly mechanism = inject(MechanismService);
  private readonly settings = inject(SettingsService);
  private readonly svgGrid = inject(SvgGridService);

  target(point: Coord, source?: Joint | Link, cylinder = false): RealJoint | undefined {
    const reach = 0.3 * SettingsService.objectScale;
    return this.mechanism
      .visibleJoints()
      .filter(
        (joint) =>
          joint !== source &&
          !this.mechanism.isPartInert(joint) &&
          !this.mechanism.attachRefusal(joint) &&
          !(
            // A cylinder can land on a pin of the same bar. Its preview must
            // see that pin too, including when it is too close to use (#369).
            !cylinder &&
            source instanceof RealJoint &&
            joint.links.some((link) => source.links.includes(link))
          ) &&
          // A link drawn from a link cannot end on that link's own joints.
          !(
            source instanceof Link &&
            (this.mechanism.rootLinkOwning(source) ?? source).joints.includes(joint)
          )
      )
      .map((joint) => ({ joint, distance: Math.hypot(joint.x - point.x, joint.y - point.y) }))
      .filter(({ distance }) => distance <= reach)
      .sort((a, b) => a.distance - b.distance)[0]?.joint;
  }

  /**
   * Resolve where a creation gesture's next point lands (picking a start point
   * or placing the far end) and the alignment guides that explain it.
   */
  resolveCreation(opts: {
    cursor: Coord;
    start?: Coord;
    source?: Joint | Link;
    placingEnd: boolean;
    snapSuspended: boolean;
    cylinder?: boolean;
  }): CreationPlacement {
    // Picking a start on a joint or a link starts from that part, not from the
    // grid, so guides there would promise a landing the click never makes.
    if (!opts.placingEnd && this.hoveringAPart()) {
      return { point: this.svgGrid.snapToGrid(opts.cursor, opts.snapSuspended), guides: [] };
    }
    const mergeTarget = opts.placingEnd
      ? this.target(opts.cursor, opts.source, opts.cylinder)
      : undefined;
    const references = this.mechanism
      .visibleJoints()
      .filter((other) => !(other instanceof PrisJoint));
    return resolveCreationPlacement({
      start: opts.placingEnd ? opts.start : undefined,
      wanted: this.svgGrid.snapToGrid(opts.cursor, opts.snapSuspended),
      mergeTarget,
      references,
      tolerance: this.svgGrid.scaleWithZoom(8),
      alignAllowed: this.settings.isSnapToAlignment.value && !opts.snapSuspended,
      snapSuspended: opts.snapSuspended,
    });
  }

  /** Where a force's free handle lands as it is aimed from `anchor`, and the guide that says why. */
  snapForceHead(anchor: Coord, wanted: Coord, snapSuspended: boolean): CreationPlacement {
    return resolveForceHead({
      anchor,
      wanted,
      tolerance: this.svgGrid.scaleWithZoom(8),
      overshoot: this.svgGrid.scaleWithZoom(40),
      alignAllowed: this.settings.isSnapToAlignment.value && !snapSuspended,
      snapSuspended,
    });
  }

  /** Pull a free joint drag onto a neighbor's axis when nearly aligned. */
  snapJoint(joint: Joint, wanted: Coord, snapSuspended: boolean): CreationPlacement {
    if (snapSuspended)
      return { point: jointBearingSnap(wanted, this.binaryPartners(joint)), guides: [] };
    if (!this.settings.isSnapToAlignment.value) return { point: wanted, guides: [] };
    const others = this.mechanism
      .getJoints()
      .filter((other) => other.id !== joint.id && !(other instanceof PrisJoint));
    const snapped = snapToAxes(wanted, others, this.svgGrid.scaleWithZoom(8));
    return { point: new Coord(snapped.point.x, snapped.point.y), guides: snapped.guides };
  }

  /** Whether the pointer is over a joint or a link, which a start click would pick. */
  private hoveringAPart(): boolean {
    const parts = [...this.mechanism.getJoints(), ...this.mechanism.getLinks()];
    return parts.some((part) => part.showHighlight);
  }

  /** The far end of every plain two-joint bar `joint` is on: what Option squares its bearing to. */
  private binaryPartners(joint: Joint): Coord[] {
    return this.mechanism
      .getLinks()
      .filter(
        (link): link is RealLink =>
          link instanceof RealLink &&
          link.subset.length === 0 &&
          link.joints.length === 2 &&
          link.joints.includes(joint) &&
          !this.mechanism.cylinderAt(link)
      )
      .map((link) => link.joints.find((other) => other.id !== joint.id))
      .filter((other): other is Joint => other !== undefined)
      .map((other) => new Coord(other.x, other.y));
  }

  /** Axis snapping for a cylinder mount drag, excluding moving cylinder members. */
  snapMount(
    sealed: Cylinder,
    dragged: Joint | undefined,
    wanted: Coord,
    snapSuspended: boolean
  ): CreationPlacement {
    if (snapSuspended) {
      const partners = dragged ? this.binaryPartners(dragged) : [];
      return { point: jointBearingSnap(wanted, partners), guides: [] };
    }
    if (!this.settings.isSnapToAlignment.value) return { point: wanted, guides: [] };
    const memberIds = new Set(cylinderJoints(sealed).map((joint) => joint.id));
    const opposite = dragged?.id === sealed.mountA.id ? sealed.mountB : sealed.mountA;
    memberIds.delete(opposite.id);
    const others = this.mechanism
      .getJoints()
      .filter((other) => !memberIds.has(other.id) && !(other instanceof PrisJoint));
    const snapped = snapToAxes(wanted, others, this.svgGrid.scaleWithZoom(8));
    return { point: new Coord(snapped.point.x, snapped.point.y), guides: snapped.guides };
  }
}
