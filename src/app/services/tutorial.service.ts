import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { canvasHandle } from './canvas-handle';
import { BUILDS, BuildId, TutorialBuild, buildStepCopy } from '../model/tutorial-lessons/builds';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { TutorialConstructionService } from './tutorial-construction.service';
import { AnalyticsService } from './analytics.service';
import { Injectable, inject, signal } from '@angular/core';
import { Joint, PrisJoint, RealJoint } from '../model/joint';
import { Link } from '../model/link';
import {
  FOUR_BAR_INPUT_SPEED,
  FOUR_BAR_INPUT_STEP,
  TUTORIAL_STEP_COUNT,
  TutorialCopy,
  TutorialProgress,
  TutorialTask,
  TutorialStepId,
  chainedLinks,
  copyFor,
  plainLinks,
  presentTutorialCard,
  progressAt,
  progressFor,
  stepOf,
  tutorialAttachEnds,
} from '../model/tutorial-steps';
import { GUIDED_INPUT_SPEED } from '../model/tutorial-hints';
import { MechanismService } from './mechanism.service';
import { ActiveObjService } from './active-obj.service';
import { PanelFoldStateService } from './panel-fold-state.service';
import { NumberUnitParserService } from './number-unit-parser.service';
import { AngularVelocityUnit, local_storage_available } from '../model/utils';
import { speedTurning, turnsClockwise } from '../model/drive-direction';
import { SettingsService, writeStoredFlag } from './settings.service';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { ViewportService } from './viewport.service';
import { SaveHistoryService } from './save-history.service';
import { UrlProcessorService } from './url-processor.service';
import { NotificationService } from './notification.service';
import { cachedPlaybackPointsOf } from '../model/playback-points';
import type { TutorialEditorGuide } from '../model/tutorial-editor-guide';

/** Remembered on this machine so the offer stops pestering someone who has met it. */
const SEEN_KEY = 'tutorialSeen';
const AUTO_SCROLL_KEY = 'tutorialAutoScroll';

/**
 * A tutorial under way in this tab, kept across a reload. Session storage,
 * because the drawing a reload brings back is this tab's too: a reload at step
 * three restored the chain and lost the tutorial, and reopening it then asked
 * to clear the very drawing it had been building.
 */
const IN_PROGRESS_KEY = 'tutorialInProgress';

/**
 * The guided first build follows a four-bar from the empty grid to a working input.
 *
 * The service holds only what the drawing cannot say for itself — whether the
 * student asked for the tutorial, whether they walked out of it, and the
 * completion state. *Which step they are on* is never stored, because
 * the drawing already knows: see `progressFor`. That is what stops it insisting
 * on a step the student has just undone. And it is why the tutorial only
 * believes a drawing it watched being built (`ownsDrawing`): it begins on a
 * cleared grid, and steps aside when a template, a file or an undo puts
 * somebody else's drawing back.
 */
@Injectable({ providedIn: 'root' })
export class TutorialService {
  build?: TutorialBuild;
  private readonly lessons = inject(TutorialLessonsService);
  private construction = inject(TutorialConstructionService);
  private readonly units = inject(NumberUnitParserService);
  get mechanismName(): string {
    return this.build ? `a ${this.build.title.toLowerCase()}` : 'a four-bar';
  }

  private readonly shortcuts = inject(KeyboardShortcutsService);
  private viewport = inject(ViewportService);
  private mechanism = inject(MechanismService);
  private settings = inject(SettingsService);
  private analytics = inject(AnalyticsService);
  private tabs = inject(SelectedTabService);
  private readonly active = inject(ActiveObjService);
  private readonly panelFolds = inject(PanelFoldStateService);
  private graphViewed = false;
  private history = inject(SaveHistoryService);
  private urlProcessor = inject(UrlProcessorService);
  private notify = inject(NotificationService);
  // History separates explicit speed entry from the fitted default.
  private readonly inputSpeedEntries = new Map<number, string>();
  private readonly playbackEntries = new Map<number, string>();
  private readonly autoScrollPreference = signal(
    local_storage_available() && localStorage.getItem(AUTO_SCROLL_KEY) === 'true'
  );
  readonly autoScroll = this.autoScrollPreference.asReadonly();

  setAutoScroll(enabled: boolean): void {
    this.autoScrollPreference.set(enabled);
    writeStoredFlag(AUTO_SCROLL_KEY, enabled);
  }

  /**
   * The history entry the tutorial's drawing began at: the cleared grid, or
   * the bare one it was started on.
   *
   * The tutorial reads its step off the drawing, so it is only telling the
   * truth about a drawing it watched being built. Somebody else's six-bar read
   * as "step 5 of 5, build a four-bar", with an input it never asked for
   * already reported done. An undo back past this entry brings that drawing
   * back, and so does opening a file or a template.
   */
  private baseline: number | undefined;

  /**
   * The history entry a different drawing arrived as, once one has -- a
   * template or an opened file. Undo back before it and the tutorial's drawing
   * is on the grid again, and its own once more. `null` is an arrival that left
   * no entry to undo, which is for good.
   */
  private replacedAt: number | null | undefined;

  started = false;
  exited = false;
  done = false;

  /** Set once the student has finished or walked out, and never unset. */
  private seen = local_storage_available() && localStorage.getItem(SEEN_KEY) === 'true';

  /** The student advances the card when they are ready. */
  viewedStep = 1;

  /** Latest card the student opened. Earlier cards stay in review even with Auto-scroll on. */
  private currentStep = 1;
  private knownStep = 1;
  private stepSyncPending = false;

  constructor() {
    this.urlProcessor.drawingReplaced.subscribe(() => {
      if (!this.started) return;
      // The first replacement is the one that matters. A second template opened
      // over the first moved this mark onto itself, and one undo then landed on
      // the first template -- which the tutorial took for its own drawing.
      if (this.replacedAt === null) return;
      if (this.replacedAt === undefined || !this.history.standsOnOrPast(this.replacedAt)) {
        const arrived = this.history.currentEntry();
        this.replacedAt = arrived === undefined || arrived === this.baseline ? null : arrived;
      }
      this.stepAside('The tutorial closed when you opened a different drawing.');
    });
    this.history.restored.subscribe(() => {
      if (this.ownsDrawing()) {
        this.syncStep(this.step());
        return;
      }
      if (!this.isRunning()) return;
      // A finished card is about the four-bar it read, and is as wrong beside
      // somebody else's drawing as a step card is.
      this.stepAside(
        this.done
          ? 'The tutorial closed because Undo brought back the previous drawing.'
          : 'Undo brought back a different drawing. Choose Redo to return to the tutorial drawing.'
      );
    });
    this.pickUpAfterReload();
    window.addEventListener('pagehide', () => this.keepForReload());
  }

  /** A tutorial under way, and its drawing, came back with the page. */
  private pickUpAfterReload(): void {
    let kept:
      | {
          exited?: boolean;
          build?: BuildId;
          done?: boolean;
          graphViewed?: boolean;
          played?: boolean;
          inputSpeedEntered?: boolean;
          currentStep?: number;
          card?: number;
        }
      | undefined;
    try {
      const raw = sessionStorage.getItem(IN_PROGRESS_KEY);
      sessionStorage.removeItem(IN_PROGRESS_KEY);
      kept = raw ? JSON.parse(raw) : undefined;
    } catch {
      kept = undefined;
    }
    if (!kept || !this.urlProcessor.restoredOnReturn) return;
    this.build =
      kept.build && kept.build !== 'four-bar' && Object.hasOwn(BUILDS, kept.build)
        ? BUILDS[kept.build]
        : undefined;
    this.started = true;
    this.exited = kept.exited === true;
    this.baseline = this.history.currentEntry();
    const input = this.chainInput();
    if ((kept.inputSpeedEntered ?? kept.done) && input) this.recordInputSpeed(input);
    this.graphViewed = kept.graphViewed === true;
    if ((kept.played ?? kept.done) && input) this.rememberPlayback(input);
    this.knownStep = this.step();
    this.done = this.guidedBuildReady() && (kept.done === true || !this.build);
    if (this.done) {
      this.lessons.markCompleted(this.build?.id ?? 'four-bar');
    }
    const reached = this.done ? this.stepCount() + 1 : this.knownStep;
    this.viewedStep = Math.min(kept.card ?? reached, reached);
    this.currentStep = Math.min(kept.currentStep ?? reached, reached);
    if (!this.exited) this.showLetters();
  }

  private keepForReload(): void {
    try {
      if (this.canResume()) {
        sessionStorage.setItem(
          IN_PROGRESS_KEY,
          JSON.stringify({
            exited: this.exited,
            build: this.build?.id,
            done: this.done,
            graphViewed: this.graphViewed,
            played: this.hasPlayed(),
            inputSpeedEntered: this.hasEnteredInputSpeed(),
            currentStep: this.currentStep,
            card: this.viewedStep,
          })
        );
      } else {
        sessionStorage.removeItem(IN_PROGRESS_KEY);
      }
    } catch {
      // Storage refused: a reload simply forgets the tutorial, as it used to.
    }
  }

  /**
   * Whether the drawing on the grid is the one this tutorial has been
   * building: nothing else has been opened over it, and undo has not gone back
   * past the grid it started on.
   */
  ownsDrawing(): boolean {
    if (!this.started || this.replacedAt === null) return false;
    if (this.replacedAt !== undefined && this.history.standsOnOrPast(this.replacedAt)) return false;
    return this.baseline === undefined || this.history.standsOnOrPast(this.baseline);
  }

  /** Put the card away because the drawing under it stopped being its own. */
  private stepAside(why: string): void {
    if (!this.isRunning()) return;
    this.exited = true;
    this.notify.news('tutorial.stepped-aside', why);
  }

  noticeStep(): void {
    if (!this.isRunning() || this.lessons.visible() || !this.ownsDrawing() || this.stepSyncPending)
      return;
    const graphChanged = this.lookingAtTutorialGraph();
    const progressChanged = this.step() !== this.knownStep || this.done !== this.guidedBuildReady();
    if (!graphChanged && !progressChanged) return;

    this.stepSyncPending = true;
    queueMicrotask(() => {
      this.stepSyncPending = false;
      if (!this.isRunning() || this.lessons.visible() || !this.ownsDrawing()) return;
      if (this.lookingAtTutorialGraph()) {
        this.panelFolds.analysisGraphs['JPos'] = true;
        this.graphViewed = true;
      }
      this.syncStep(this.step());
    });
  }

  private syncStep(now: number): void {
    const ready = this.guidedBuildReady();
    if (now < this.knownStep || (this.done && !ready)) {
      this.done = false;
      this.currentStep = Math.min(this.currentStep, now);
      this.viewedStep = Math.min(this.viewedStep, now);
      if (!this.build && now <= FOUR_BAR_INPUT_STEP) {
        this.graphViewed = false;
        this.tabs.setTab(TabID.EDIT);
      }
    }
    this.knownStep = now;
    if (!this.done && ready && this.isRunning() && !this.lessons.visible()) this.complete();
  }

  // ---------- where the student is ----------

  progress(): TutorialProgress {
    return progressFor(this.mechanism.joints, this.mechanism.links);
  }

  step(): number {
    return this.drawingStep();
  }

  drawingStep(): number {
    const step = this.rawStep();
    if (this.build) return Math.min(step, this.stepCount());
    if (step <= FOUR_BAR_INPUT_STEP) return step;
    return this.mechanismReady() ? TUTORIAL_STEP_COUNT : FOUR_BAR_INPUT_STEP;
  }

  private rawStep(): number {
    return this.build
      ? this.construction.progress(this.build).step
      : stepOf(this.mechanism.joints, this.mechanism.links);
  }

  stepCount(): number {
    return this.build ? this.build.stepCount : TUTORIAL_STEP_COUNT;
  }

  /** A completed card waits for Next Step before opening the next set of controls. */
  editorGuide(): TutorialEditorGuide | undefined {
    if (!this.isRunning() || this.onSummary() || this.lessons.visible() || !this.ownsDrawing())
      return undefined;
    if (this.viewingCompleted()) return { action: 'review', readOnly: this.reviewingEarlierStep() };
    if (this.kinematicStep()) return { action: 'observe' };

    if (this.build) {
      const progress = this.construction.progress(this.build);
      const step = this.build.steps[progress.step - 1];
      if (progress.correction) {
        const joint = progress.correction.joint;
        return {
          action: 'correction',
          correction: progress.correction.kind,
          correctionCylinder: progress.correction.cylinder,
          joints: joint ? [joint] : [],
        };
      }
      if (!step) return this.inputSpeedGuide();
      const { joints } = progress;
      const pin = joints[step.at];
      const other = step.groundTogether ? joints[step.groundTogether] : undefined;
      if (step.action === 'ground') {
        return {
          action: step.action,
          joints: [pin, other].filter((joint): joint is RealJoint => !!joint),
        };
      }
      if (step.action === 'slot') {
        const carrier = this.linkBetween(joints['C'], joints['D']);
        if (pin instanceof PrisJoint && this.construction.hasBuildSlot(pin, progress))
          return { action: 'slider', joints: [pin] };
        return { action: 'slot', slotJoint: pin, slotLink: carrier };
      }
      if (step.fromBar)
        return { action: step.action, link: this.linkBetween(joints['A'], joints['B']) };
      return { action: step.action, joints: pin ? [pin] : [] };
    }

    const { step, target, alsoTarget, straightChain, groundedMiddle } = this.progress();
    if (groundedMiddle?.length)
      return { action: 'correction', correction: 'ground', joints: groundedMiddle };
    const dragJoints = straightChain
      ? this.chainMovers().filter((joint) => joint.links.length > 1)
      : undefined;
    switch (step) {
      case 1:
        return { action: 'bar' };
      case 2:
        return {
          action: 'attach',
          joints: tutorialAttachEnds(this.mechanism.joints, this.mechanism.links),
        };
      case 3:
        return {
          action: 'ground',
          joints: [target, alsoTarget].filter((joint): joint is RealJoint => !!joint),
          dragJoints,
        };
      case 4:
        return { action: 'input', joints: target ? [target] : [], dragJoints };
      case 5:
        return this.inputSpeedGuide(dragJoints);
    }
  }

  private inputSpeedGuide(dragJoints?: readonly Joint[]): TutorialEditorGuide {
    const input = this.chainInput();
    return input
      ? { action: 'input', joints: [input], dragJoints }
      : { action: 'observe', dragJoints };
  }

  inputSpeedTarget(): RealJoint | undefined {
    if (!this.isRunning() || this.viewedStep !== this.inputStep() || this.requiresCorrection())
      return undefined;
    if (!this.ownsDrawing() || this.lessons.visible() || this.rawStep() <= this.inputStep())
      return undefined;
    return this.chainInput();
  }

  recordInputSpeed(joint: RealJoint): void {
    if (!this.canResume()) return;
    const entry = this.history.currentEntry();
    if (entry !== undefined && this.chainInput() === joint)
      this.inputSpeedEntries.set(entry, joint.id);
  }

  private hasEnteredInputSpeed(input = this.chainInput()): boolean {
    return (
      !!input &&
      [...this.inputSpeedEntries].some(
        ([entry, id]) => id === input.id && this.history.standsOnOrPast(entry)
      )
    );
  }

  private linkBetween(a?: RealJoint, b?: RealJoint): Link | undefined {
    if (!a || !b) return undefined;
    return this.mechanism.links.find((link) => link.joints.includes(a) && link.joints.includes(b));
  }

  /** What the card is showing, which may be a step the drawing is past. */
  viewedProgress(): Omit<TutorialProgress, 'step'> {
    if (this.build) {
      const step = this.build.steps[this.viewedStep - 1];
      const progress = this.construction.progress(this.build);
      const correction =
        this.viewedStep === Math.min(progress.step, this.stepCount())
          ? progress.correction
          : undefined;
      return {
        offScript: correction?.message,
        target: correction ? correction.joint : this.construction.buildTarget(step, progress),
      };
    }
    if (this.kinematicStep()) return { target: this.analysisJoint() };
    return progressAt(
      this.mechanism.joints,
      this.mechanism.links,
      this.viewedStep as TutorialStepId
    );
  }

  pendingInputSpeed(): RealJoint | undefined {
    const input = this.inputSpeedTarget();
    return input && !this.hasEnteredInputSpeed(input) ? input : undefined;
  }

  assistInputSpeed(): void {
    const input = this.pendingInputSpeed();
    if (!input) return;
    const target = this.build
      ? (this.build.steps[this.inputStep() - 1].inputSpeed ?? GUIDED_INPUT_SPEED)
      : FOUR_BAR_INPUT_SPEED;
    const clockwise = turnsClockwise(this.mechanism.driveSpeedOf(input));
    this.mechanism.setDriveSpeed(input, speedTurning(clockwise, target));
    this.mechanism.updateMechanism(true);
    this.recordInputSpeed(input);
  }

  private speedCopy(value: number, linear: boolean): { value: number; unit: string } {
    if (linear) return { value, unit: this.units.unitLabel(this.settings.lengthUnit.value) + '/s' };
    const unit = this.settings.inputSpeedUnit.value;
    const converted = this.units.convertAngularVelocity(value, AngularVelocityUnit.RPM, unit);
    return { value: Number(converted.toFixed(2)), unit: this.units.unitLabel(unit) };
  }

  copy(): TutorialCopy {
    const build = this.build;
    const step = build?.steps[this.viewedStep - 1];
    const chrome = {
      touch: this.viewport.isTouch(),
      sheetPanel: this.viewport.isPhone(),
      multiSelect: this.shortcuts.modifiers.find(({ id }) => id === 'select.add')?.keys,
      inputSpeed: this.speedCopy(step?.inputSpeed ?? FOUR_BAR_INPUT_SPEED, step?.at === 'drive'),
    };
    const progress = build && this.construction.progress(build);
    const pin = step && progress && progress.joints[step.at];
    const existingSlotNeedsType =
      step?.action === 'slot' &&
      progress &&
      pin instanceof PrisJoint &&
      !pin.rotates &&
      this.construction.hasBuildSlot(pin, progress);
    const copy =
      progress && step
        ? buildStepCopy(
            step,
            chrome,
            (role) => this.construction.label(progress, role),
            progress.joints,
            !!existingSlotNeedsType
          )
        : copyFor({ ...this.viewedProgress(), step: this.viewedStep as TutorialStepId }, chrome);
    const card = presentTutorialCard(
      copy,
      build?.id ?? 'four-bar',
      this.viewedStep,
      this.stepCount()
    );
    if (this.viewedStep !== this.stepCount() || this.mechanism.solvingIsDeferred) return card;
    if (
      this.mechanism.syncMechanisms &&
      this.mechanism.mechanisms.filter((one) => one.isMechanismValid()).length > 1
    )
      return card;

    const input = this.chainInput();
    if (!input) return card;
    const index = this.mechanism.indexOfMechanismContaining(input);
    const markers = cachedPlaybackPointsOf(
      this.mechanism.mechanisms[index],
      this.mechanism.driveProfileOf(index)
    );
    if (!markers.length) return card;
    return {
      ...card,
      hints: [
        ...(card.hints ?? []),
        {
          text: 'Yellow dots on the animation bar show where motion reverses or the links can switch paths. Select a dot to jump there.',
        },
      ],
    };
  }

  checklistDone(task: TutorialTask): boolean {
    if (this.viewingCompleted()) return true;
    switch (task.kind) {
      case 'second-link':
        return !!chainedLinks(plainLinks(this.mechanism.joints, this.mechanism.links), 2);
      case 'third-link':
        return !!this.chain();
      case 'ground':
        return !!task.joint?.ground;
      case 'input':
        return !!this.chainInput();
      case 'speed':
        return this.hasEnteredInputSpeed();
      case 'analysis':
        return this.tabs.getCurrentTab() === TabID.ANALYZE;
      case 'graph':
        return this.hasViewedGraph();
      case 'play':
        return this.hasPlayed();
      default:
        return false;
    }
  }

  onSummary(): boolean {
    return this.viewedStep > this.stepCount();
  }

  reviewingEarlierStep(): boolean {
    return this.viewedStep < this.currentStep;
  }

  viewingCompleted(): boolean {
    return (
      this.viewedStep < this.drawingStep() || (this.viewedStep === this.stepCount() && this.done)
    );
  }

  canVisitStep(step: number): boolean {
    if (step === this.stepCount() + 1) return this.done;
    return step >= 1 && step <= this.drawingStep();
  }

  canGoBack(): boolean {
    return this.canVisitStep(this.viewedStep - 1);
  }

  canGoForward(): boolean {
    return this.viewingCompleted();
  }

  goBack(): void {
    this.goToStep(this.viewedStep - 1);
  }

  goForward(): void {
    if (this.canGoForward()) this.goToStep(this.viewedStep + 1);
  }

  goToStep(step: number): void {
    if (!this.canVisitStep(step) || step === this.viewedStep) return;
    canvasHandle()?.abandonGesture();
    this.viewedStep = step;
    this.currentStep = Math.max(this.currentStep, step);
  }

  /**
   * Why the last step cannot be finished yet, when the mechanism the student
   * built will not run.
   *
   * Without this the card said "press Play" over a Play button that did
   * nothing, and Do This Step For Me changed the mode and stopped there. The
   * reason is the setup drawer's own first blocker, quoted, so the card and the
   * drawer cannot disagree about what is wrong.
   */
  stuckReason(): string | undefined {
    if (this.viewingCompleted() || this.viewedStep !== this.inputStep()) return undefined;
    if (this.requiresCorrection()) return undefined;
    const input = this.chainInput();
    if (!input) return undefined;
    const machine = this.mechanism.mechanismContaining(input);
    if (machine?.isMechanismValid()) return undefined;
    const readiness = this.mechanism.readinessOfPart(input);
    const blocker = readiness?.checks.find((check) => check.severity === 'blocker');
    return blocker ? blocker.title : 'Check the input and connections';
  }

  playbackPrompt(): boolean {
    return (
      this.isRunning() &&
      this.viewedStep === this.stepCount() &&
      !this.lessons.visible() &&
      this.ownsDrawing() &&
      this.mechanismReady() &&
      !this.hasPlayed()
    );
  }

  playAssistedStep(): void {
    if (!this.onlyPlaybackRemaining()) return;
    this.mechanism.setAllPlaying(true);
    this.recordPlayback();
  }

  onlyPlaybackRemaining(): boolean {
    return this.playbackPrompt() && (!!this.build || this.hasViewedGraph());
  }

  recordPlayback(): void {
    if (
      !this.isRunning() ||
      this.lessons.visible() ||
      !this.ownsDrawing() ||
      !this.mechanismReady() ||
      this.reviewingEarlierStep() ||
      this.hasPlayed()
    )
      return;
    const input = this.chainInput();
    if (
      input &&
      this.mechanism.isMechanismPlaying(this.mechanism.indexOfMechanismContaining(input))
    ) {
      this.rememberPlayback(input);
      this.noticeStep();
    }
  }

  private rememberPlayback(input: RealJoint): void {
    const entry = this.history.currentEntry();
    if (entry !== undefined) this.playbackEntries.set(entry, input.id);
  }

  private hasPlayed(): boolean {
    const id = this.chainInput()?.id;
    return (
      !!id &&
      [...this.playbackEntries].some(
        ([entry, input]) => input === id && this.history.standsOnOrPast(entry)
      )
    );
  }

  private guidedBuildReady(): boolean {
    return this.mechanismReady() && (!!this.build || this.hasViewedGraph()) && this.hasPlayed();
  }

  private inputStep(): number {
    return this.build ? this.build.stepCount : FOUR_BAR_INPUT_STEP;
  }

  private mechanismReady(): boolean {
    if (this.rawStep() <= this.inputStep() || this.requiresCorrection()) return false;
    if (!this.build && this.progress().groundedMiddle?.length) return false;
    const input = this.chainInput();
    return (
      !!input &&
      this.hasEnteredInputSpeed(input) &&
      this.mechanism.mechanismContaining(input)?.isMechanismValid() === true
    );
  }

  requiresCorrection(): boolean {
    if (this.build) return !!this.construction.progress(this.build).correction;
    return this.rawStep() >= FOUR_BAR_INPUT_STEP && !!this.progress().straightChain;
  }

  kinematicStep(): boolean {
    return (
      this.isRunning() &&
      !this.lessons.visible() &&
      !this.build &&
      this.viewedStep === TUTORIAL_STEP_COUNT
    );
  }

  private analysisJoint(): RealJoint | undefined {
    const movers = this.chainMovers();
    return movers.find((joint) => joint.name === 'B') ?? movers[0];
  }

  private hasViewedGraph(): boolean {
    return this.graphViewed;
  }

  private lookingAtTutorialGraph(): boolean {
    return (
      this.kinematicStep() &&
      !this.hasViewedGraph() &&
      this.ownsDrawing() &&
      this.tabs.getCurrentTab() === TabID.ANALYZE &&
      this.active.graphType === 'Joint' &&
      this.active.graphJoint === this.analysisJoint() &&
      this.mechanismReady()
    );
  }

  /** The chain of links the tutorial is reading, if there is one yet. */
  private chain(): Link[] | undefined {
    return chainedLinks(plainLinks(this.mechanism.joints, this.mechanism.links));
  }

  /** The moving joints of that chain: the ones whose velocity is the lesson. */
  private chainMovers(): RealJoint[] {
    const joints = new Set<RealJoint>();
    for (const link of this.chain() ?? []) {
      for (const joint of link.joints)
        if (joint instanceof RealJoint && !joint.ground) joints.add(joint);
    }
    return [...joints];
  }

  /** The input on the chain the tutorial is reading, if one is set. */
  private chainInput(): RealJoint | undefined {
    if (this.build) {
      const drive = this.build.steps.find((step) => step.action === 'input');
      const joint = drive && this.construction.progress(this.build).joints[drive.at];
      return joint?.input ? joint : undefined;
    }
    const chain = this.chain();
    if (!chain) return undefined;
    for (const link of chain) {
      for (const joint of link.joints) {
        if (joint instanceof RealJoint && joint.input) return joint;
      }
    }
    return undefined;
  }

  /**
   * Where the card is asking for a move the current mode does not offer.
   *
   * Adding a link is in the Edit menus only, and Synthesis has a menu of its
   * own, so a student who wandered into another mode mid-build right-clicked
   * the grid and found no Link anywhere.
   */
  wrongMode(): boolean {
    if (!this.isRunning() || this.onSummary() || this.kinematicStep()) return false;
    return !this.viewingCompleted() && this.tabs.getCurrentTab() !== TabID.EDIT;
  }

  /** Live, so the tutorial is never running beside a card nobody asked for. */
  isRunning(): boolean {
    return this.started && !this.exited;
  }

  isRingJoint(joint: Joint): boolean {
    const guide = this.editorGuide();
    if (this.kinematicStep())
      return (
        !this.viewingCompleted() &&
        this.tabs.getCurrentTab() === TabID.ANALYZE &&
        this.analysisJoint() === joint
      );
    if (guide?.action === 'ground') {
      const pending = guide.joints?.filter((one) => one instanceof RealJoint && !one.ground);
      return pending?.length ? pending.includes(joint) : guide.angleJoint === joint;
    }
    return !!guide && guide.action !== 'review' && this.viewedProgress().target === joint;
  }

  /**
   * The offer that hangs off the Edit panel's empty state.
   *
   * Gone for good once the student has finished it or walked out — from then
   * on the way back in is the project menu, which is where a second reading of
   * a tutorial belongs.
   */
  offerVisible(): boolean {
    return !this.started && !this.seen;
  }

  /**
   * The one line the Edit panel keeps while the card is not showing.
   *
   * Deliberately not gated on the tutorial still running: walking out is the
   * main way of ending up here, and a student who exits at step two and then
   * wants back in has nowhere else to go — the offer above it is spent by
   * then, and the project menu is a thing you have to already know about.
   */
  resumeVisible(): boolean {
    return this.canResume() && !this.isRunning();
  }

  /**
   * Whether opening the tutorial now carries on with its own drawing rather
   * than starting again: it is under way, unfinished, and the drawing on the
   * grid is still the one it has been building.
   */
  canResume(): boolean {
    return this.started && this.ownsDrawing();
  }

  resumeLabel(): string {
    if (this.done) return 'Review Tutorial';
    return `Resume Tutorial, step ${this.step()} of ${this.stepCount()}`;
  }

  // ---------- entering and leaving ----------

  /**
   * Open the tutorial: carry on where it was, or begin it on a bare grid.
   *
   * Beginning clears whatever is drawn, so a caller with a drawing on the grid
   * asks first through `TutorialEntryService`. It never
   * begins on a drawing it did not build: every step is read off the drawing,
   * and somebody else's mechanism reads as steps they never took.
   */
  start(): void {
    if (this.canResume()) {
      this.resume();
      return;
    }
    this.restart();
  }

  private resume(): void {
    this.exited = false;
    this.knownStep = this.step();
    this.currentStep = this.done ? this.stepCount() + 1 : this.knownStep;
    this.viewedStep = this.currentStep;
    if (!this.done) this.tabs.setTab(TabID.EDIT);
    this.showLetters();
  }

  /**
   * The copy names joints by letter -- "right-click joint A, the ringed one"
   * -- and the letters are off by default. A tutorial that points at a name
   * the student cannot see on the grid is pointing at nothing.
   */
  private showLetters(): void {
    this.settings.isShowID.next(true);
  }

  /**
   * Walked out of. The drawing is left exactly as it is: a student who quits
   * three links in has three links, not a rolled-back grid.
   */
  exit(): void {
    this.exited = true;
    this.remember();
  }

  /** Whether restarting would throw away work the student has done. */
  restartWouldDiscard(): boolean {
    return (
      this.mechanism.joints.length > 0 ||
      this.mechanism.links.length > 0 ||
      this.mechanism.forces.length > 0
    );
  }

  /** Back to a bare grid and step one. The only thing that discards work. */
  restart(): void {
    canvasHandle()?.abandonGesture();
    this.analytics.track('tutorial_begin');
    // Stopped first: a drawing cleared while it plays leaves the transport
    // running over an empty grid, and the first bar drawn is then mid-play.
    this.mechanism.setAllPlaying(false);
    this.settings.animating.next(false);
    this.mechanism.deleteAll();
    this.started = true;
    this.exited = false;
    this.done = false;
    this.inputSpeedEntries.clear();
    this.playbackEntries.clear();
    this.graphViewed = false;
    this.replacedAt = undefined;
    // The entry the clear made, or the bare grid's own when there was nothing
    // to clear. Undo before it is somebody else's drawing.
    this.baseline = this.history.currentEntry();
    this.knownStep = 1;
    this.currentStep = 1;
    this.viewedStep = 1;
    this.tabs.setTab(TabID.EDIT);
    this.showLetters();
  }

  /**
   * The offer turned down without being opened.
   *
   * Marked the same way finishing it is. The offer is a question asked once,
   * and "no" has to be as final an answer as "yes" — otherwise every new
   * session asks again, which is what made the tour it replaced so easy to
   * resent. The project menu is still the way in.
   */
  dismissOffer(): void {
    this.remember();
  }

  private remember(): void {
    this.seen = true;
    writeStoredFlag(SEEN_KEY, true);
  }

  // ---------- finishing ----------

  private complete(): void {
    this.done = true;
    this.lessons.markCompleted(this.build?.id ?? 'four-bar');
    this.analytics.track('tutorial_complete');
    this.remember();
  }

  // ---------- doing it for them ----------

  /**
   * Make the current step's move on the student's behalf.
   *
   * Every branch goes through the same service call the context menu uses, so
   * what lands is what they would have drawn, undoable in the usual way.
   */
  doStepForMe(): boolean {
    if (this.onSummary() || this.viewingCompleted() || this.onlyPlaybackRemaining()) return true;
    // The drawing's step, never the viewed one: the button offers to make the
    // move that is actually outstanding, even if the card has been turned back
    // to re-read something finished.
    if (this.requiresCorrection()) return true;
    canvasHandle()?.abandonGesture();
    if (this.kinematicStep()) {
      const joint = this.analysisJoint();
      if (joint && this.mechanismReady()) {
        this.tabs.setTab(TabID.ANALYZE);
        this.active.updateSelectedObj(joint);
        if (this.viewport.isPhone()) this.tabs.sheetExpanded.set(true);
        this.noticeStep();
      }
      return true;
    }
    const build = this.build;
    const before = this.rawStep();
    const entry = this.history.currentEntry();
    const action = build?.steps[before - 1];
    const inputStep = this.inputStep();
    if (before <= inputStep) {
      // Made where the student would make it, and on a still drawing: the
      // edits below are the Edit menus' own, and a structural edit mid-play is
      // one the app refuses everywhere else.
      this.mechanism.setAllPlaying(false);
      this.settings.animating.next(false);
      if (this.tabs.getCurrentTab() !== TabID.EDIT) this.tabs.setTab(TabID.EDIT);
    } else if (this.stuckReason()) {
      // Playing a mechanism that cannot run reads nothing. The card says why,
      // and the caller opens the setup that lists the fix.
      return false;
    }
    if (before > inputStep) this.assistInputSpeed();
    else if (action && build) this.construction.assist(build, action);
    else if (!build) this.construction.assistFourBar(before);
    const didNotAdvance = before <= inputStep && this.rawStep() === before;
    if (didNotAdvance && (build || before !== 2 || this.history.currentEntry() === entry)) {
      this.notify.news(
        'tutorial.cannot-do',
        'Follow the instructions on the tutorial card, or choose Undo to return to an earlier step.'
      );
    }
    return true;
  }
}
