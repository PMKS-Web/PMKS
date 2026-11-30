import { Injectable, inject } from '@angular/core';
import { Coord } from '../model/coord';
import { PrisJoint, RealJoint } from '../model/joint';
import { BuildStep, TutorialBuild } from '../model/tutorial-lessons/builds';
import { ActiveObjService } from './active-obj.service';
import { MechanismService } from './mechanism.service';
import { GridUtilsService } from './grid-utils.service';
import { SvgGridService } from './svg-grid.service';
import { freeCanvasRect } from './view-framing';

@Injectable({ providedIn: 'root' })
export class TutorialConstructionService {
  private readonly mechanism = inject(MechanismService);
  private readonly selection = inject(ActiveObjService);
  private readonly gridUtils = inject(GridUtilsService);
  private readonly grid = inject(SvgGridService);

  joint(id: string) {
    if (id === 'seal') return this.mechanism.sealedStructures()[0]?.seal;
    return this.mechanism.joints.find(
      (joint): joint is RealJoint => joint instanceof RealJoint && joint.id === id
    );
  }

  private link(at: string, to?: string) {
    return this.mechanism.links.find((link) =>
      [at, to].every((id) => link.joints.some((joint) => joint.id === id))
    );
  }

  satisfied(step: BuildStep): boolean {
    const joint = this.joint(step.at);
    const link = this.link(step.at, step.to);
    switch (step.action) {
      case 'bar':
      case 'attach':
      case 'connect':
        return !!link;
      case 'ground':
        return !!joint?.ground;
      case 'input':
        return !!joint?.input;
      case 'slider':
        return joint instanceof PrisJoint && joint.rotates && joint.ground;
      case 'point': {
        const tip = this.joint(step.to!);
        const pin = this.joint(step.point!);
        if (!joint || !tip || !pin || !link?.joints.includes(pin)) return false;
        // The two ends of the platen straddle its mount. Allow hand placement
        // within a quarter of its half-length as the learner drags the tracer.
        const error = Math.hypot(pin.x + tip.x - 2 * joint.x, pin.y + tip.y - 2 * joint.y);
        return error <= 0.25 * Math.hypot(tip.x - joint.x, tip.y - joint.y);
      }
      case 'weld':
        return !!joint?.isWelded;
      case 'cylinder':
        return this.mechanism
          .sealedStructures()
          .some((c) => c.mountB === joint && c.mountA.id === (step.to ?? 'C'));
      case 'slot':
        return (
          joint instanceof PrisJoint &&
          joint.rotates &&
          joint.isSlotWellFormed &&
          joint.carrier === this.link('C', 'D')
        );
      case 'load':
        return this.mechanism.forces.some((force) => link?.forces.includes(force));
    }
  }

  conflict(step: BuildStep): string | undefined {
    if (
      step.action === 'point' &&
      this.link(step.at, step.to)?.joints.some((pin) => pin.id === step.point)
    )
      return undefined;
    const pin =
      step.action === 'point'
        ? step.point
        : step.action === 'bar' || step.action === 'attach'
          ? step.to
          : undefined;
    if (pin && this.joint(pin))
      return (
        'Pin ' +
        pin +
        ' already exists on another part. Undo the extra placement and follow the highlighted joint.'
      );
    return undefined;
  }

  runIssue(build: TutorialBuild): string | undefined {
    const input = this.joint(build.id === 'cylinder' ? 'seal' : 'A');
    if (!input || this.mechanism.mechanismContaining(input)?.isMechanismValid()) return undefined;
    return (
      this.mechanism.readinessOfPart(input)?.checks.find((check) => check.severity === 'blocker')
        ?.title ?? 'The mechanism cannot move through this pose.'
    );
  }

  // Fit the suggested layout to the student's first link, including its rotation.
  point(build: TutorialBuild, id: string): Coord {
    const [x, y] = build.points[id];
    const a = this.joint('A'),
      b = this.joint('B');
    if (a && b) {
      const [ax, ay] = build.points['A'],
        [bx, by] = build.points['B'];
      const dx = bx - ax,
        dy = by - ay,
        length2 = dx * dx + dy * dy;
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

  target(build: TutorialBuild, step: BuildStep): Coord | undefined {
    const joint = this.joint(step.at);
    if (step.action === 'bar' && !joint) return this.point(build, step.at);
    if (step.action === 'cylinder') return this.point(build, step.to ?? 'C');
    if (step.action === 'point' || step.action === 'load') {
      const end = this.joint(step.to!);
      if (end && joint) return new Coord((end.x + joint.x) / 2, (end.y + joint.y) / 2);
    }
    return joint;
  }

  assist(build: TutorialBuild, step: BuildStep): void {
    if (this.satisfied(step)) return;
    this.mechanism.rewindToStart();
    const joint = this.joint(step.at);
    if (joint) this.selection.updateSelectedObj(joint);
    switch (step.action) {
      case 'bar':
        if (!this.mechanism.links.length) this.grid.updateObjectScale();
        this.mechanism.addBar(this.point(build, step.at), this.point(build, step.to!));
        break;
      case 'attach':
        if (joint) this.mechanism.addBarFrom(joint, this.point(build, step.to!));
        break;
      case 'ground':
        this.mechanism.toggleGround();
        break;
      case 'input':
        this.mechanism.adjustInput();
        break;
      case 'slider':
        this.mechanism.toggleSlider();
        break;
      case 'connect': {
        const end = this.joint(step.to!);
        if (joint && end) this.mechanism.joinWithBar(joint, end);
        break;
      }
      case 'weld':
        if (joint) this.mechanism.weldJoint(joint);
        break;
      case 'point':
      case 'load': {
        const link = this.link(step.at, step.to);
        if (!link) return;
        this.selection.updateSelectedObj(link);
        if (step.action === 'point') {
          const target = this.point(build, step.point!);
          const pin = this.joint(step.point!);
          if (pin) {
            this.gridUtils.dragJoint(pin, target);
            this.mechanism.updateMechanism(true);
          } else this.mechanism.addJointAt(target);
        } else this.mechanism.createForceAtCOM();
        break;
      }
      case 'cylinder':
        if (joint)
          this.mechanism.createCylinderFrom(
            this.point(build, step.to ?? 'C'),
            joint,
            undefined,
            undefined,
            joint
          );
        break;
      case 'slot': {
        const carrier = this.link('C', 'D'),
          a = this.joint('C'),
          b = this.joint('D');
        if (!joint || !carrier || !a || !b) return;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const along = Math.min(
          1,
          Math.max(0, ((joint.x - a.x) * dx + (joint.y - a.y) * dy) / (dx * dx + dy * dy))
        );
        if (
          this.mechanism.cutSlotOn(joint, {
            carrier,
            a,
            b,
            x: a.x + along * dx,
            y: a.y + along * dy,
          })
        )
          this.mechanism.save();
        break;
      }
    }
  }
}
