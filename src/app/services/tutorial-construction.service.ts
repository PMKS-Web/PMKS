import { Injectable, inject } from '@angular/core';
import { Coord } from '../model/coord';
import { PrisJoint, RealJoint } from '../model/joint';
import { bodiesUnder } from '../model/link';
import { BuildStep, TutorialBuild } from '../model/tutorial-lessons/builds';
import {
  BuildProgress,
  buildLink,
  progressOfBuild,
} from '../model/tutorial-lessons/build-progress';
import { ActiveObjService } from './active-obj.service';
import { MechanismService } from './mechanism.service';
import { GridUtilsService } from './grid-utils.service';
import { JointTypeService } from './joint-type.service';
import { SvgGridService } from './svg-grid.service';
import { freeCanvasRect } from './view-framing';

@Injectable({ providedIn: 'root' })
export class TutorialConstructionService {
  private readonly mechanism = inject(MechanismService);
  private readonly selection = inject(ActiveObjService);
  private readonly gridUtils = inject(GridUtilsService);
  private readonly jointTypes = inject(JointTypeService);
  private readonly grid = inject(SvgGridService);

  private held?: { revision: number; build: TutorialBuild; progress: BuildProgress };

  private get links() {
    const members = new Set(
      this.mechanism.sealedStructures().flatMap(({ barrel, rod }) => [barrel, rod])
    );
    return bodiesUnder(this.mechanism.links).filter(
      (link) => !link.subset.length && !members.has(link)
    );
  }

  progress(build: TutorialBuild): BuildProgress {
    const revision = this.mechanism.cylinderRevision;
    if (this.held?.revision === revision && this.held.build === build) return this.held.progress;
    const progress = progressOfBuild(build, this.links, this.mechanism.sealedStructures());
    this.held = { revision, build, progress };
    return progress;
  }

  label(progress: BuildProgress, role: string): string {
    const { joints } = progress;
    if (role.length === 2) {
      const [a, b] = role;
      return buildLink(this.links, joints[a], joints[b])?.name ?? role;
    }
    return joints[role]?.name ?? role;
  }

  // Fit suggested placements to the student's first link, including its rotation.
  private point(build: TutorialBuild, id: string, progress: BuildProgress): Coord {
    const [x, y] = build.points[id];
    const { A: a, B: b } = progress.joints;
    if (a && b) {
      const [ax, ay] = build.points['A'];
      const [bx, by] = build.points['B'];
      const dx = bx - ax;
      const dy = by - ay;
      const length2 = dx * dx + dy * dy;
      const re = ((b.x - a.x) * dx + (b.y - a.y) * dy) / length2;
      const im = ((b.y - a.y) * dx - (b.x - a.x) * dy) / length2;
      return new Coord(a.x + re * (x - ax) - im * (y - ay), a.y + im * (x - ax) + re * (y - ay));
    }
    const box = freeCanvasRect(document.getElementById('canvas')!);
    const scale = Math.min(box.width / 7, box.height / 5);
    return this.grid.screenToModelFromXY(
      box.x + box.width / 2 + x * scale,
      box.y + box.height / 2 - (y - 1) * scale
    );
  }

  assist(build: TutorialBuild, step: BuildStep): void {
    this.mechanism.rewindToStart();
    const progress = this.progress(build);
    if (progress.correction) return;
    const joint = progress.joints[step.at];
    if (joint) this.selection.updateSelectedObj(joint);
    switch (step.action) {
      case 'bar':
        if (!this.mechanism.links.length) this.grid.updateObjectScale();
        this.mechanism.addBar(
          this.point(build, step.at, progress),
          this.point(build, step.to!, progress)
        );
        break;
      case 'attach':
        if (joint) this.mechanism.addBarFrom(joint, this.point(build, step.to!, progress));
        break;
      case 'ground':
        if (joint) this.mechanism.toggleGround();
        break;
      case 'input':
        if (joint) this.mechanism.adjustInput();
        break;
      case 'slider':
        if (joint) this.setHorizontalSlot(joint);
        break;
      case 'weld':
        if (joint) this.jointTypes.set(joint, 'welded');
        break;
      case 'point': {
        const link = buildLink(this.links, joint, progress.joints[step.to!]);
        if (!link) return;
        this.selection.updateSelectedObj(link);
        const target = this.point(build, step.point!, progress);
        const pin = progress.joints[step.point!];
        if (pin) {
          this.gridUtils.dragJoint(pin, target);
          this.mechanism.updateMechanism(true);
        } else {
          this.mechanism.addJointAt(target);
        }
        break;
      }
      case 'cylinder':
        if (joint)
          this.mechanism.createCylinderFrom(
            this.point(build, step.to!, progress),
            joint,
            undefined,
            undefined,
            joint
          );
        break;
      case 'slot': {
        const { C: a, D: b } = progress.joints;
        const carrier = buildLink(this.links, a, b);
        if (!joint || !carrier || !a || !b) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const along = Math.min(
          1,
          Math.max(0, ((joint.x - a.x) * dx + (joint.y - a.y) * dy) / (dx * dx + dy * dy))
        );
        this.mechanism.batched(() => {
          if (joint instanceof PrisJoint && joint.carrier === carrier && joint.isSlotWellFormed) {
            this.jointTypes.set(joint, 'pin-in-slot');
            return;
          }
          if (
            !this.mechanism.cutSlotOn(joint, {
              carrier,
              a,
              b,
              x: a.x + along * dx,
              y: a.y + along * dy,
            })
          )
            return;
          const slider = this.mechanism.sliderFor(joint);
          if (slider && !slider.rotates) this.jointTypes.set(slider, 'pin-in-slot');
          this.mechanism.save();
        });
        break;
      }
    }
  }

  private setHorizontalSlot(joint: RealJoint): void {
    this.mechanism.batched(() => {
      if (!this.jointTypes.set(joint, 'pin-in-slot')) return;
      const slider = this.mechanism.sliderFor(joint);
      if (slider && slider.angle_rad !== 0) {
        slider.angle_rad = 0;
        this.mechanism.updateMechanism(true);
      }
    });
  }
}
