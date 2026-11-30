import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { MODEL_SCALE } from '../model/render-scale';
import { Coord } from '../model/coord';
import { RealJoint, PrisJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { LessonCue, PracticePart } from '../model/tutorial-lessons/lesson';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { ActiveObjService } from './active-obj.service';
import { MechanismService } from './mechanism.service';
import { SettingsService } from './settings.service';
import { SynthesisBuilderService } from './synthesis/synthesis-builder.service';
import { SynthesisSolutionService } from './synthesis/synthesis-solution.service';
import { COR } from './synthesis/synthesis-util';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { TutorialWorkspaceService } from './tutorial-workspace.service';
import { SaveHistoryService } from './save-history.service';
import { SvgGridService } from './svg-grid.service';
import { GridUtilsService } from './grid-utils.service';

@Injectable({ providedIn: 'root' })
export class TutorialDemonstrationService {
  private readonly workspace = inject(TutorialWorkspaceService);
  private readonly lessons = inject(TutorialLessonsService);
  private readonly tabs = inject(SelectedTabService);
  private readonly mechanism = inject(MechanismService);
  private readonly selection = inject(ActiveObjService);
  private readonly settings = inject(SettingsService);
  private readonly design = inject(SynthesisBuilderService);
  private readonly solution = inject(SynthesisSolutionService);
  private readonly history = inject(SaveHistoryService);
  private readonly grid = inject(SvgGridService);
  private readonly gridUtils = inject(GridUtilsService);
  private readonly revealRequest = signal(0);
  readonly reveal = this.revealRequest.asReadonly();
  private stopPlayback?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const page = this.lessons.current();
      if (page.kind !== 'lesson' || !this.workspace.active()) return;
      untracked(() => this.focus(page.lesson.steps[page.step].cue, page.mode.id));
    });
  }

  reset(): void {
    this.stopDemo();
  }

  focus(cue: LessonCue, lessonMode: TabID): void {
    this.stopDemo();
    const mode = cue.mode ?? lessonMode;
    if (this.tabs.getCurrentTab() !== mode) this.lessons.requestMode(mode);
    if (cue.along === 0) this.mechanism.rewindToStart();
    else if (cue.along !== undefined)
      this.mechanism.seekAllAlong(this.mechanism.masterMechanismIndex(), cue.along);
    const part = this.part(cue.part);
    if (part) this.selection.updateSelectedObj(part);
  }

  show(cue: LessonCue, mode: TabID): void {
    this.focus(cue, mode);
    this.revealRequest.update((request) => request + 1);
    switch (cue.demonstrate) {
      case 'positions':
        this.placePositions();
        break;
      case 'generate':
      case 'preview':
        this.generate();
        if (this.solution.generated)
          this.solution.setPhase(this.solution.positionPhases()[1] ?? this.solution.startPhase());
        break;
      case 'branch': {
        const current = this.solution.picked();
        const other =
          current &&
          this.solution
            .allAssemblies()
            .find((one) => one.pair === current.pair && one.key !== current.key);
        if (other) this.solution.pick(other.key);
        break;
      }
      case 'insert':
        if (this.solution.insert() === 'done') this.grid.scaleToFitLinkage();
        break;
      case 'load': {
        if (!this.mechanism.forces.length) {
          const link = this.part('link');
          if (link) {
            this.mechanism.rewindToStart();
            this.selection.updateSelectedObj(link);
            this.mechanism.createForceAtCOM();
          }
        }
        if (cue.control !== 'add-force') this.focus(cue, mode);
        break;
      }
      case 'play':
        if (this.mechanism.oneValidMechanismExists()) {
          this.mechanism.setAllPlaying(true);
          this.settings.animating.next(true);
          this.stopPlayback = setTimeout(() => this.stopDemo(), 1800);
        }
        break;
      case 'resize':
        this.resizeOutput();
        break;
      case 'hold': {
        const part = this.part('output');
        if (part instanceof RealLink) this.mechanism.setBarHold(part, 'length', true);
        break;
      }
      case 'mass': {
        const part = this.part('link');
        if (part instanceof RealLink && this.mechanism.assignBodyMass(part, 1)) {
          this.mechanism.updateMechanism(true);
        }
        break;
      }
      case 'speed': {
        const part = this.part('input');
        if (part instanceof RealJoint) {
          this.mechanism.setDriveSpeed(part, 2 * this.mechanism.driveSpeedOf(part));
          this.mechanism.updateMechanism(true);
        }
        break;
      }
    }
  }

  private resizeOutput(): void {
    const link = this.part('output');
    if (
      !(link instanceof RealLink) ||
      link.joints.length !== 2 ||
      link.hold === 'length' ||
      link.hold === 'both'
    )
      return;
    const anchor = link.joints.find((joint) => joint instanceof RealJoint && joint.ground);
    const moving = link.joints.find((joint) => joint instanceof RealJoint && !joint.ground);
    if (!(moving instanceof RealJoint) || !anchor) return;
    this.mechanism.rewindToStart();
    const end = new Coord(
      anchor.x + 1.1 * (moving.x - anchor.x),
      anchor.y + 1.1 * (moving.y - anchor.y)
    );
    this.gridUtils.dragJoint(moving, end);
    this.mechanism.updateMechanism(true);
  }

  part(role?: PracticePart) {
    const { joints, links, forces } = this.mechanism;
    const input = joints.find((joint) => joint instanceof RealJoint && joint.input);
    switch (role) {
      case 'input':
        return input;
      case 'slider':
        return joints.find((joint) => joint instanceof PrisJoint);
      case 'joint':
        return joints.find(
          (joint) => joint instanceof RealJoint && !joint.ground && joint.links.length > 1
        );
      case 'link':
        return (
          links.find(
            (link) =>
              link instanceof RealLink &&
              link.joints.every((joint) => !(joint instanceof RealJoint && joint.ground))
          ) ?? links[0]
        );
      case 'output':
        return (
          links.find(
            (link) =>
              link instanceof RealLink &&
              link.joints.length === 2 &&
              link.joints.some(
                (joint) => joint instanceof RealJoint && joint.ground && joint !== input
              )
          ) ?? links[0]
        );
      case 'force':
        return forces[0];
      default:
        return undefined;
    }
  }

  private placePositions(): void {
    if (this.design.isFullyDefined()) return;
    if (this.design.hasDesign()) return;
    this.design.applyDecoded({
      length: 5 * MODEL_SCALE,
      reference: COR.CENTER,
      endsOnly: true,
      allowDefect: false,
      constrain: false,
      stage: 'working',
      ownedJointIds: [],
      poses: [
        [0, 0, 0],
        [4, 2, 25],
        [7, 7, 50],
      ].map(([x, y, thetaDegrees]) => ({
        at: new Coord(x * MODEL_SCALE, y * MODEL_SCALE),
        thetaDegrees,
      })),
    });
    this.history.save();
    this.grid.scaleToFitLinkage();
  }

  private generate(): void {
    this.placePositions();
    if (!this.solution.generated) this.solution.generate();
  }

  private stopDemo(): void {
    if (this.stopPlayback === undefined) return;
    clearTimeout(this.stopPlayback);
    this.stopPlayback = undefined;
    this.mechanism.pauseInPlace();
    this.settings.animating.next(false);
  }
}
