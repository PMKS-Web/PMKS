import { Injectable, inject, signal } from '@angular/core';
import { cachedPlaybackPointsOf, playbackTimeOf } from '../model/playback-points';
import { canvasHandle } from './canvas-handle';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { TutorialConstructionService } from './tutorial-construction.service';
import { AnalyticsService } from './analytics.service';
import { Joint, RealJoint } from '../model/joint';
import { Link, bodiesUnder } from '../model/link';
import { MechanismService } from './mechanism.service';
import { ActiveObjService } from './active-obj.service';
import { PanelFoldStateService } from './panel-fold-state.service';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { ViewportService } from './viewport.service';
import { local_storage_available } from '../model/utils';
import { SettingsService, writeStoredFlag } from './settings.service';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { SaveHistoryService } from './save-history.service';
import { UrlProcessorService } from './url-processor.service';
import { NotificationService } from './notification.service';
import type { TutorialEditorGuide } from '../model/tutorial-editor-guide';
import {
  isMomentTask,
  type Lesson,
  type LessonId,
  type TaskSpec,
  type TutorialEvent,
  type TutorialReading,
} from '../model/tutorials/lesson';
import { lessonById } from '../model/tutorials/lessons';
import {
  fillNames,
  linkBetween,
  progressOfLesson,
  type DrawingProgress,
  type LessonCorrection,
  type LessonDrawing,
  type Roles,
} from '../model/tutorials/lesson-progress';
import { START_DRAWINGS } from '../model/tutorials/start-drawings';

/** Remembered on this machine so the offer stops pestering someone who has met it. */
const SEEN_KEY = 'tutorialSeen';
/** Whether a finished step moves on by itself. On unless the learner turned it off. */
const AUTO_ADVANCE_KEY = 'tutorialAutoAdvance';

/**
 * A tutorial under way in this tab, kept across a reload. Session storage,
 * because the drawing a reload brings back is this tab's too.
 */
const IN_PROGRESS_KEY = 'tutorialInProgress';

/** One task as the card shows it: its words with this drawing's names, and whether it is done. */
export interface TaskView {
  spec: TaskSpec;
  before: string;
  after: string;
  done: boolean;
}

/**
 * The guided lessons: which one is open, which step the learner is on, and
 * what the card should say about it.
 *
 * The service holds only what the drawing cannot say for itself -- which
 * lesson was opened, whether the learner walked out, and the moments a step
 * asked for (a Play, a drag, an Undo) once they have happened. *Which step they
 * are on* is never stored: it is read off the drawing (`progressOfLesson`), so
 * an undo takes the card back with it. And the tutorial only believes a drawing
 * it watched being built (`ownsDrawing`): it steps aside when a template, a file
 * or an undo puts somebody else's drawing back.
 */
@Injectable({ providedIn: 'root' })
export class TutorialService {
  private readonly lessons = inject(TutorialLessonsService);
  private readonly construction = inject(TutorialConstructionService);
  private readonly shortcuts = inject(KeyboardShortcutsService);
  private readonly viewport = inject(ViewportService);
  private readonly mechanism = inject(MechanismService);
  private readonly settings = inject(SettingsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly tabs = inject(SelectedTabService);
  private readonly active = inject(ActiveObjService);
  private readonly panelFolds = inject(PanelFoldStateService);
  private readonly history = inject(SaveHistoryService);
  private readonly urlProcessor = inject(UrlProcessorService);
  private readonly notify = inject(NotificationService);

  /** The lesson open now, or last open. */
  lesson: Lesson = lessonById('four-bar')!;

  started = false;
  exited = false;
  done = false;

  /** The step the card is showing, from 1; one past the last is the summary. */
  viewedStep = 1;
  /** The furthest step the learner has opened, so a step they went back to can be told apart. */
  private furthestViewed = 1;

  private readonly autoAdvancePreference = signal(
    !local_storage_available() || localStorage.getItem(AUTO_ADVANCE_KEY) !== 'false'
  );
  /** Whether a finished step moves on by itself after a short pause. */
  readonly autoAdvance = this.autoAdvancePreference.asReadonly();

  /** Moments seen, keyed `step:task` (both from 0). Kept until the drawing goes back past them. */
  private readonly moments = new Set<string>();

  private seen = local_storage_available() && localStorage.getItem(SEEN_KEY) === 'true';

  /** The history entry the tutorial's drawing began at. Undo before it is somebody else's. */
  private baseline: number | undefined;
  /**
   * The entry a different drawing arrived as, once one has. `null` is an
   * arrival that left no entry to undo, which is for good.
   */
  private replacedAt: number | null | undefined;
  /** Set while the tutorial loads its own start drawing, which is not somebody else's. */
  private loadingStart = false;

  private held?: { key: string; lesson: Lesson; progress: DrawingProgress };
  private knownStep = 1;
  private syncPending = false;
  private firstPeak?: number;
  private secondPeak?: number;

  /** The starter uses centimeters. The force solver reports torque in newton-meters. */
  private peakTorque(): number | undefined {
    const machine = this.mechanism.mechanisms[this.machineIndex()];
    if (!machine?.isMechanismValid()) return;
    let peak = -Infinity;
    for (const frame of machine.getForceAnalysis('static').frames) {
      if (frame.status === 'ok' && frame.inputEffort?.kind === 'torque')
        peak = Math.max(peak, frame.inputEffort.valueSI);
    }
    return Number.isFinite(peak) ? peak * 100 : undefined;
  }

  torqueComparison(): { first: number; second?: number } | undefined {
    if (this.lesson.id !== 'force' || this.firstPeak === undefined || this.viewedStep < 3) return;
    return { first: this.firstPeak, second: this.viewedStep >= 5 ? this.secondPeak : undefined };
  }

  constructor() {
    this.urlProcessor.drawingReplaced.subscribe(() => {
      if (!this.started || this.loadingStart) return;
      if (this.replacedAt === null) return;
      if (this.replacedAt === undefined || !this.history.standsOnOrPast(this.replacedAt)) {
        const arrived = this.history.currentEntry();
        this.replacedAt = arrived === undefined || arrived === this.baseline ? null : arrived;
      }
      this.stepAside('The tutorial closed when you opened a different drawing.');
    });
    this.history.restored.subscribe(() => {
      if (this.ownsDrawing()) {
        this.syncStep();
        return;
      }
      if (!this.isRunning()) return;
      this.stepAside(
        this.done
          ? 'The tutorial closed because Undo brought back the previous drawing.'
          : 'Undo brought back a different drawing. Choose Redo to return to the tutorial drawing.'
      );
    });
    this.history.undone.subscribe(() => this.record('undo'));
    this.pickUpAfterReload();
    window.addEventListener('pagehide', () => this.keepForReload());
  }

  setAutoAdvance(enabled: boolean): void {
    this.autoAdvancePreference.set(enabled);
    writeStoredFlag(AUTO_ADVANCE_KEY, enabled);
  }

  // ---------- reading the drawing ----------

  /** The drawing as the lesson engine reads it. */
  drawing(): LessonDrawing {
    const members = new Set(
      this.mechanism.sealedStructures().flatMap(({ barrel, rod }) => [barrel, rod])
    );
    return {
      joints: this.mechanism.joints,
      allLinks: this.mechanism.links,
      links: bodiesUnder(this.mechanism.links).filter(
        (link) => !link.subset.length && !members.has(link)
      ),
      cylinders: this.mechanism.sealedStructures(),
      forces: this.mechanism.forces,
      rootOf: (link) => this.mechanism.rootLinkOwning(link),
    };
  }

  /** The drawing's answer for the open lesson, read once per edit. */
  progress(): DrawingProgress {
    const key = [
      this.mechanism.drawingRevision,
      this.history.currentEntry(),
      this.mechanism.forces.length,
    ].join('|');
    if (this.held?.key === key && this.held.lesson === this.lesson) return this.held.progress;
    const progress = progressOfLesson(this.lesson, this.drawing());
    this.held = { key, lesson: this.lesson, progress };
    return progress;
  }

  roles(): Roles {
    return this.progress().roles;
  }

  explanation(): string {
    return fillNames(
      this.lesson.steps[this.viewedStep - 1].why,
      this.roles(),
      this.drawing().links
    );
  }

  stepCount(): number {
    return this.lesson.steps.length;
  }

  private taskDone(step: number, index: number): boolean {
    const task = this.lesson.steps[step]?.tasks[index];
    if (!task) return false;
    if (this.progress().correction?.restore) return false;
    if (
      task.kind === 'force' &&
      this.firstPeak === undefined &&
      this.mechanism.forces[0]?.mag !== 1
    )
      return false;
    if (
      task.kind === 'event' &&
      task.event === 'play' &&
      !this.mechanism.mechanisms[this.machineIndex()]?.isMechanismValid()
    )
      return false;
    // Keep the graph prerequisites live while the learner is working with it.
    // Once the gesture is recorded, changing the selection must not undo the step.
    if (task.kind === 'mode' || task.kind === 'select') {
      const pendingGesture = this.lesson.steps[step].tasks.some(
        (later, i) => i > index && later.kind === 'event' && !this.moments.has(`${step}:${i}`)
      );
      if (pendingGesture && !this.stateHolds(task, this.roles())) return false;
    }
    if (isMomentTask(task)) return this.moments.has(`${step}:${index}`);
    return this.progress().done[step]?.[index] === true;
  }

  stepDone(step: number): boolean {
    const tasks = this.lesson.steps[step - 1]?.tasks ?? [];
    return tasks.every((_, index) => this.taskDone(step - 1, index));
  }

  /** The first step not yet done, from 1; one past the last when every step is. */
  step(): number {
    for (let step = 1; step <= this.stepCount(); step++) if (!this.stepDone(step)) return step;
    return this.stepCount() + 1;
  }

  /** The tasks of the step the card is showing, with this drawing's names in them. */
  tasks(step = this.viewedStep): TaskView[] {
    const roles = this.roles();
    const links = this.drawing().links;
    return (this.lesson.steps[step - 1]?.tasks ?? []).map((spec, index) => {
      const text = fillNames(spec.say, roles, links);
      const label = spec.control?.label;
      const at = label ? text.indexOf(label) : -1;
      return {
        spec,
        before: at < 0 ? text : text.slice(0, at),
        after: at < 0 ? '' : text.slice(at + label!.length),
        done: this.taskDone(step - 1, index),
      };
    });
  }

  /**
   * The step's tip with the learner's own shortcut in it. A tip about the
   * right-click menu or a keyboard modifier means nothing on a touch screen.
   */
  tip(step = this.viewedStep): string | undefined {
    const tip = this.lesson.steps[step - 1]?.tip;
    if (!tip) return undefined;
    if (this.viewport.isTouch() && /right-click|\{multiSelect\}/.test(tip)) return undefined;
    const multi =
      this.shortcuts.modifiers.find(({ id }) => id === 'select.add')?.keys ?? 'Shift + click';
    return fillNames(tip.replace('{multiSelect}', multi), this.roles(), this.drawing().links);
  }

  /** A tracer point the learner made without being asked, worth one line of explanation. */
  strayTracer(): RealJoint | undefined {
    if (this.lesson.steps.some((step) => step.tasks.some((task) => task.kind === 'tracer')))
      return undefined;
    const roles = new Set(Object.values(this.roles()));
    return this.mechanism.joints.find(
      (joint): joint is RealJoint =>
        joint instanceof RealJoint && !roles.has(joint) && this.mechanism.isTracerPoint(joint)
    );
  }

  correction(): LessonCorrection | undefined {
    if (this.viewingCompleted()) return undefined;
    if (
      this.lesson.id === 'force' &&
      this.firstPeak === undefined &&
      this.mechanism.forces.length &&
      this.mechanism.forces[0].mag !== 1
    ) {
      return {
        message: 'Select the arrow in Edit and set its magnitude to 1 N for the first reading.',
      };
    }
    return this.progress().correction;
  }

  // ---------- the moments a step asks for ----------

  /**
   * Note that something happened. Kept only when the open step is asking for
   * exactly that, after the tasks before it: pressing Play in step two does not
   * finish step four, and an Undo means nothing before the drag it undoes.
   */
  record(event: TutorialEvent, target?: unknown): void {
    if (!this.watching()) return;
    const step = this.step();
    if (step > this.stepCount()) return;
    this.lesson.steps[step - 1].tasks.forEach((task, index) => {
      if (task.kind !== 'event' || task.event !== event) return;
      if (!this.earlierTasksDone(step - 1, index)) return;
      if (task.target && this.roles()[task.target] !== target) return;
      if (event === 'scrub' && this.lesson.id === 'force') this.firstPeak = this.peakTorque();
      if (event === 'play' && !this.anyPlaying()) return;
      this.moments.add(`${step - 1}:${index}`);
    });
    this.noticeStep();
  }

  /** Playback started on the tutorial's drawing. */
  recordPlayback(): void {
    this.record('play');
  }

  private earlierTasksDone(step: number, index: number): boolean {
    return this.lesson.steps[step].tasks
      .slice(0, index)
      .every((_, before) => this.taskDone(step, before));
  }

  private anyPlaying(): boolean {
    return this.mechanism.isMechanismPlaying(this.machineIndex());
  }

  private machineIndex(): number {
    const joint = this.roles()['A'];
    return joint ? this.mechanism.indexOfMechanismContaining(joint) : -1;
  }

  private graphSelected(role: string): boolean {
    const force = this.lesson.id === 'force';
    return (
      this.tabs.getCurrentTab() === (force ? TabID.FORCE : TabID.ANALYZE) &&
      (!force || this.settings.forceAnalysisMode.value === 'static') &&
      this.active.graphType === 'Joint' &&
      !!this.roles()[role] &&
      this.active.graphJoint === this.roles()[role]
    );
  }

  private watching(): boolean {
    return this.isRunning() && !this.lessons.visible() && this.ownsDrawing();
  }

  /** The moments that are a state rather than an event: a mode, a selection, a graph. */
  private heldStates(): string[] {
    const step = this.step();
    if (step > this.stepCount() || this.progress().correction?.restore) return [];
    const roles = this.roles();
    const held: string[] = [];
    this.lesson.steps[step - 1].tasks.forEach((task, index) => {
      const id = `${step - 1}:${index}`;
      if (this.moments.has(id) || !this.earlierTasksDone(step - 1, index)) return;
      if (this.stateHolds(task, roles)) held.push(id);
    });
    return held;
  }

  private observeStates(): void {
    for (const id of this.heldStates()) {
      this.moments.add(id);
      const [step, index] = id.split(':').map(Number);
      const task = this.lesson.steps[step].tasks[index];
      if (task.kind === 'select' && task.graph) {
        const key = { position: 'JPos', velocity: 'JVel', torque: 'static:JInputForce' }[
          task.graph
        ];
        this.panelFolds.analysisGraphs[key] = true;
        if (task.graph === 'torque' && step === this.stepCount() - 1)
          this.secondPeak = this.peakTorque();
      }
    }
  }

  private stateHolds(task: TaskSpec, roles: Roles): boolean {
    const tab = this.tabs.getCurrentTab();
    switch (task.kind) {
      case 'mode':
        return (
          tab ===
          (task.tab === 'kinematic'
            ? TabID.ANALYZE
            : task.tab === 'edit'
              ? TabID.EDIT
              : TabID.FORCE)
        );
      case 'select':
        return !!roles[task.at] && this.graphSelected(task.at);
      default:
        return false;
    }
  }

  // ---------- keeping the card in step ----------

  /**
   * Ask the drawing whether the step has changed. Called from the card's
   * change detection, because an edit ends in `updateMechanism`, which
   * publishes on nothing this could listen to.
   */
  noticeStep(): void {
    if (!this.watching() || this.syncPending || !this.needsSync()) return;
    this.syncPending = true;
    queueMicrotask(() => {
      this.syncPending = false;
      if (!this.watching()) return;
      this.observeStates();
      this.syncStep();
    });
  }

  /**
   * Whether anything is out of step, asked before queueing the sync: the card
   * asks on every change-detection pass, and a microtask queued on every pass
   * starts the next pass, forever.
   */
  private needsSync(): boolean {
    const now = this.step();
    return (
      now !== this.knownStep ||
      (!this.done && now > this.stepCount()) ||
      this.heldStates().length > 0
    );
  }

  private syncStep(): void {
    const now = this.step();
    if (now < this.knownStep || (this.done && now <= this.stepCount())) {
      // The drawing went back: the moments of the step it reopened, and of every
      // step after it, are asked for again rather than assumed.
      for (const id of [...this.moments]) {
        if (Number(id.split(':')[0]) >= now - 1) this.moments.delete(id);
      }
      if (now <= 3) this.firstPeak = undefined;
      this.secondPeak = undefined;
      this.done = false;
      this.viewedStep = Math.min(this.viewedStep, now);
      this.furthestViewed = Math.min(this.furthestViewed, now);
    }
    this.knownStep = this.step();
    if (!this.done && this.knownStep > this.stepCount() && this.isRunning()) this.complete();
  }

  // ---------- navigation ----------

  onSummary(): boolean {
    return this.viewedStep > this.stepCount();
  }

  /** The card is showing a step that is finished. */
  viewingCompleted(): boolean {
    return this.viewedStep <= this.stepCount() && this.stepDone(this.viewedStep);
  }

  /** The learner turned back to a step they had already moved on from. */
  reviewingEarlierStep(): boolean {
    return this.viewedStep < this.furthestViewed;
  }

  canVisitStep(step: number): boolean {
    if (step === this.stepCount() + 1) return this.done;
    return step >= 1 && step <= Math.min(this.step(), this.stepCount());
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
    this.furthestViewed = Math.max(this.furthestViewed, step);
  }

  // ---------- what the canvas and panels may offer ----------

  /** The open step's first unfinished task: what the controls follow. */
  private openTask(): { step: number; index: number; task: TaskSpec } | undefined {
    const step = this.step();
    if (step > this.stepCount()) return undefined;
    const tasks = this.lesson.steps[step - 1].tasks;
    const index = tasks.findIndex((_, at) => !this.taskDone(step - 1, at));
    return index < 0 ? undefined : { step, index, task: tasks[index] };
  }

  /** Every unfinished task of the open step, so a step's two grounds are both live. */
  private openTasks(): TaskSpec[] {
    const step = this.step();
    if (step > this.stepCount()) return [];
    return this.lesson.steps[step - 1].tasks.filter((_, at) => !this.taskDone(step - 1, at));
  }

  /**
   * What the open step lets the learner create, and which joint switches it
   * has in mind, for the canvas and the panels to follow. Undefined when no
   * tutorial is steering.
   *
   * Only creation and a joint's own switches follow it. Undo, Delete, dragging
   * and turning a switch off stay available everywhere, as they are in the app,
   * so the tutorial teaches the habits the app rewards.
   */
  editorGuide(): TutorialEditorGuide | undefined {
    if (!this.watching() || this.onSummary()) return undefined;
    const correction = this.progress().correction;
    if (correction && !this.viewingCompleted()) {
      return { action: 'correction', joints: correction.joint ? [correction.joint] : [] };
    }
    if (this.viewingCompleted()) return { action: 'review' };
    const tasks = this.openTasks();
    const first = tasks[0];
    if (!first) return { action: 'observe' };
    const roles = this.roles();
    const links = this.drawing().links;
    const jointsOf = (kind: TaskSpec['kind']) =>
      tasks.flatMap((task) => {
        if (task.kind !== kind || !('at' in task)) return [];
        const joint = roles[task.at];
        return joint ? [joint] : [];
      });
    const linkOf = (on: readonly [string, string]) =>
      linkBetween(links, roles[on[0]], roles[on[1]]);
    switch (first.kind) {
      case 'add-link':
        return { action: 'bar' };
      case 'attach-link':
        return { action: 'attach', joints: jointsOf('attach-link') };
      case 'ground':
        return { action: 'ground', joints: jointsOf('ground') };
      case 'input':
        return { action: 'input', joints: jointsOf('input') };
      case 'joint-type':
        return { action: 'joint-type', jointType: first.type, joints: jointsOf('joint-type') };
      case 'place-in-slot':
        return {
          action: 'slot',
          joints: jointsOf('place-in-slot'),
          slotJoint: roles[first.at],
          slotLink: linkOf(first.on),
        };
      case 'attach-cylinder':
        return { action: 'cylinder', joints: jointsOf('attach-cylinder') };
      case 'tracer':
        return { action: 'tracer', link: linkOf(first.on) };
      case 'force':
        return { action: 'force', link: linkOf(first.on) };
      default:
        return { action: 'observe' };
    }
  }

  /** The joint the card is talking about, ringed on the grid. */
  isRingJoint(joint: Joint): boolean {
    if (!this.watching() || this.onSummary() || this.viewingCompleted()) return false;
    const correction = this.progress().correction;
    if (correction) return correction.joint === joint;
    const roles = this.roles();
    const first = this.openTask()?.task;
    return this.openTasks().some((task) => {
      if (task.kind !== first?.kind) return false;
      if (task.kind === 'event' && task.target) return roles[task.target] === joint;
      if (!('at' in task) || roles[task.at] !== joint) return false;
      if (task.kind === 'ground') return !(joint as RealJoint).ground;
      if (task.kind === 'select') return this.tabs.isAnalysisMode();
      return true;
    });
  }

  /**
   * Where the step asks for a move the current mode does not offer: building
   * is in Edit, so a learner who wandered into an analysis mode mid-build is
   * told where to go.
   */
  wrongMode(): boolean {
    const open = this.openTask();
    if (!this.watching() || !open || this.viewedStep !== open.step) return false;
    const inEdit = !isMomentTask(open.task);
    return inEdit && this.tabs.getCurrentTab() !== TabID.EDIT;
  }

  /**
   * Why the open step's Play cannot happen yet, quoted from the setup drawer's
   * own first blocker so the card and the drawer cannot disagree.
   */
  stuckReason(): string | undefined {
    const open = this.openTask();
    if (!open || open.task.kind !== 'event' || open.task.event !== 'play') return undefined;
    if (this.viewedStep !== open.step || this.progress().correction) return undefined;
    if (this.mechanism.mechanisms[this.machineIndex()]?.isMechanismValid()) return undefined;
    const part =
      this.mechanism.joints.find((joint) => joint instanceof RealJoint && joint.input) ??
      this.mechanism.joints[0];
    const readiness = part && this.mechanism.readinessOfPart(part);
    const blocker = readiness?.checks.find((check) => check.severity === 'blocker');
    return blocker ? blocker.title : 'Check the input and connections';
  }

  /** The Play button wears the tutorial's highlight when Play is what the step wants. */
  playbackPrompt(): boolean {
    const open = this.openTask();
    return (
      this.watching() &&
      open?.task.kind === 'event' &&
      open.task.event === 'play' &&
      this.viewedStep === open.step &&
      !this.stuckReason()
    );
  }

  /** In Edit, point to the load to change, then identify it quietly during comparison. */
  forceMagnitudeCue(): 'action' | 'reading' | undefined {
    if (!this.watching() || this.lesson.id !== 'force' || this.tabs.getCurrentTab() !== TabID.EDIT)
      return;
    const load = this.active.selectedForce;
    if (!load || load !== this.mechanism.forces[0]) return;
    const open = this.openTask();
    if (open?.step === this.viewedStep && open.task.kind === 'double-load') return 'action';
    if (this.viewedStep === this.stepCount() && Math.abs(load.mag - 2) < 1e-6) return 'reading';
    return;
  }

  /** Keep the reading in view until the learner leaves this card, even once Next appears. */
  readingAsked(): TutorialReading | undefined {
    if (!this.watching() || this.onSummary()) return;
    const task = this.lesson.steps[this.viewedStep - 1].tasks.find(
      (one) => one.kind === 'select' && one.reading
    );
    if (task?.kind !== 'select' || !this.graphSelected(task.at)) return;
    // Back can show the 1 N measurement while the drawing still carries 2 N.
    if (
      task.reading === 'torque-max' &&
      this.viewedStep === 3 &&
      this.mechanism.forces[0]?.mag !== 1
    )
      return;
    return task.reading;
  }

  /** The mode tab the open step asks for, so the top bar can point at it. */
  modeAsked(): TabID | undefined {
    const open = this.openTask();
    if (!this.watching() || !open || open.step !== this.viewedStep) return undefined;
    if (
      this.lesson.id === 'force' &&
      open.task.kind === 'event' &&
      open.task.event === 'setup-open'
    )
      return TabID.FORCE;
    if (open.task.kind !== 'mode') return undefined;
    return open.task.tab === 'kinematic'
      ? TabID.ANALYZE
      : open.task.tab === 'edit'
        ? TabID.EDIT
        : TabID.FORCE;
  }

  /** The open step is read in an analysis panel, so the drawer must leave it room. */
  analysisStep(): boolean {
    const open = this.openTask();
    return !!open && this.watching() && isMomentTask(open.task) && open.task.kind !== 'event';
  }

  // ---------- entering and leaving ----------

  /** Live, so the tutorial is never running beside a card nobody asked for. */
  isRunning(): boolean {
    return this.started && !this.exited;
  }

  ownsDrawing(): boolean {
    if (!this.started || this.replacedAt === null) return false;
    if (this.replacedAt !== undefined && this.history.standsOnOrPast(this.replacedAt)) return false;
    return this.baseline === undefined || this.history.standsOnOrPast(this.baseline);
  }

  private stepAside(why: string): void {
    if (!this.isRunning()) return;
    this.exited = true;
    this.notify.news('tutorial.stepped-aside', why);
  }

  /** The offer on the Edit panel's empty state, until it has been met once. */
  offerVisible(): boolean {
    return !this.started && !this.seen;
  }

  /** The one line the Edit panel keeps while the card is put away. */
  resumeVisible(): boolean {
    return this.canResume() && !this.isRunning();
  }

  /** Opening this lesson now carries on with its own drawing. */
  canResume(id: LessonId = this.lesson.id): boolean {
    return this.started && this.lesson.id === id && this.ownsDrawing();
  }

  resumeLabel(): string {
    if (this.done && this.step() > this.stepCount()) return `Review ${this.lesson.title} Tutorial`;
    const step = Math.min(this.step(), this.stepCount());
    return `Resume ${this.lesson.title}, step ${step} of ${this.stepCount()}`;
  }

  /** Carry on with the lesson's own drawing, at the step the drawing is on. */
  resume(): void {
    this.exited = false;
    this.held = undefined;
    this.syncStep();
    this.viewedStep = this.done ? this.stepCount() + 1 : Math.min(this.knownStep, this.stepCount());
    this.furthestViewed = this.viewedStep;
    this.showLetters();
  }

  /** Whether starting a lesson would replace work on the grid. */
  restartWouldDiscard(): boolean {
    return (
      this.mechanism.joints.length > 0 ||
      this.mechanism.links.length > 0 ||
      this.mechanism.forces.length > 0
    );
  }

  /**
   * Begin a lesson from its start: a bare grid, or its partly built drawing.
   * The only thing that discards work, and the caller asks first.
   */
  begin(lesson: Lesson): void {
    canvasHandle()?.abandonGesture();
    this.analytics.track('tutorial_begin');
    // Stopped first: a drawing replaced while it plays leaves the transport running.
    this.mechanism.setAllPlaying(false);
    this.settings.animating.next(false);
    this.lesson = lesson;
    this.held = undefined;
    this.moments.clear();
    this.firstPeak = this.secondPeak = undefined;
    this.started = true;
    this.exited = false;
    this.done = false;
    this.replacedAt = undefined;
    if (lesson.start) {
      this.loadingStart = true;
      try {
        this.urlProcessor.updateFromURL(START_DRAWINGS[lesson.start], true, false, true);
      } finally {
        this.loadingStart = false;
      }
    } else {
      this.mechanism.deleteAll();
    }
    // The entry the clear or the load made. Undo before it is somebody else's drawing.
    this.baseline = this.history.currentEntry();
    this.knownStep = 1;
    this.viewedStep = 1;
    this.furthestViewed = 1;
    this.active.clearPartSelection();
    this.tabs.setTab(TabID.EDIT);
    this.showLetters();
  }

  /** The card names joints by letter, and the letters are off by default. */
  private showLetters(): void {
    this.settings.isShowID.next(true);
  }

  /** Walked out of. The drawing stays exactly as it is. */
  exit(): void {
    this.exited = true;
    this.remember();
  }

  dismissOffer(): void {
    this.remember();
  }

  private remember(): void {
    this.seen = true;
    writeStoredFlag(SEEN_KEY, true);
  }

  private complete(): void {
    this.done = true;
    this.lessons.markCompleted(this.lesson.id);
    this.analytics.track('tutorial_complete');
    this.remember();
  }

  // ---------- doing it for them ----------

  helpEvent(): TutorialEvent | undefined {
    const task = this.openTask()?.task;
    return task?.kind === 'event' ? task.event : undefined;
  }

  /** Whether the step still has a task the assist button can do. */
  hasNextTask(): boolean {
    return !!this.openTask() && !this.correction();
  }

  /**
   * Finish the displayed step through the same calls the Edit panel uses.
   * If Play is blocked, the caller opens the setup drawer that names the fix.
   */
  doThisStepForMe(): boolean {
    canvasHandle()?.abandonGesture();
    const step = this.viewedStep;
    for (let open = this.openTask(); open?.step === step; open = this.openTask()) {
      if (this.progress().correction) break;
      if (this.stuckReason()) return false;
      const { index, task } = open;
      if (isMomentTask(task)) {
        this.performMoment(task);
        // A skipped drag is explicit. Never undo an unrelated edit.
        if (task.kind === 'event' && (task.event === 'drag' || task.event === 'undo'))
          this.moments.add(`${step - 1}:${index}`);
        this.observeStates();
      } else {
        this.construction.assist(this.lesson, task, this.roles());
      }
      if (!this.taskDone(step - 1, index)) break;
    }
    this.noticeStep();
    return true;
  }

  private performMoment(task: TaskSpec): void {
    const roles = this.roles();
    switch (task.kind) {
      case 'event':
        if (task.event === 'play') {
          this.mechanism.setAllPlaying(true);
          this.record('play');
        } else if (task.event === 'scrub' || task.event === 'marker') {
          const index = this.machineIndex();
          const machine = this.mechanism.mechanisms[index];
          if (!machine) return;
          this.mechanism.setAllPlaying(false);
          if (task.event === 'marker') {
            const point = cachedPlaybackPointsOf(machine, this.mechanism.driveProfileOf(index))[0];
            if (!point) return;
            this.mechanism.seekMechanism(index, point.timeSeconds);
          } else if (this.lesson.id === 'four-bar') {
            const id = roles['B']?.id;
            let highest = -Infinity,
              sample = 0;
            machine.joints.forEach((pose, i) => {
              const joint = pose.find((one) => one.id === id);
              if (joint && joint.y > highest) {
                highest = joint.y;
                sample = i;
              }
            });
            this.mechanism.seekMechanism(index, playbackTimeOf(machine, sample));
          } else {
            this.mechanism.seekMechanismTo(index, 0.35);
          }
          this.record(task.event);
        }
        return;
      case 'mode':
        this.tabs.setTab(
          task.tab === 'kinematic' ? TabID.ANALYZE : task.tab === 'edit' ? TabID.EDIT : TabID.FORCE
        );
        return;
      case 'select': {
        const joint = roles[task.at];
        if (!joint) return;
        if (task.graph === 'torque') this.settings.forceAnalysisMode.next('static');
        this.tabs.setTab(task.graph === 'torque' ? TabID.FORCE : TabID.ANALYZE);
        this.active.updateSelectedObj(joint);
        if (this.viewport.isPhone()) this.tabs.sheetExpanded.set(true);
        return;
      }
    }
  }

  // ---------- surviving a reload ----------

  private pickUpAfterReload(): void {
    let kept:
      | {
          lesson?: LessonId;
          exited?: boolean;
          moments?: string[];
          firstPeak?: number;
          secondPeak?: number;
          card?: number;
          furthest?: number;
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
    this.lesson = lessonById(kept.lesson) ?? this.lesson;
    this.started = true;
    this.exited = kept.exited === true;
    this.baseline = this.history.currentEntry();
    this.firstPeak = kept.firstPeak;
    this.secondPeak = kept.secondPeak;
    kept.moments?.forEach((id) => this.moments.add(id));
    this.knownStep = this.step();
    this.done = this.knownStep > this.stepCount();
    if (this.done) this.lessons.markCompleted(this.lesson.id);
    const reached = this.done ? this.stepCount() + 1 : this.knownStep;
    this.viewedStep = Math.min(kept.card ?? reached, reached);
    this.furthestViewed = Math.min(kept.furthest ?? reached, reached);
    if (!this.exited) this.showLetters();
  }

  private keepForReload(): void {
    try {
      if (this.started && this.ownsDrawing()) {
        sessionStorage.setItem(
          IN_PROGRESS_KEY,
          JSON.stringify({
            lesson: this.lesson.id,
            exited: this.exited,
            moments: [...this.moments],
            firstPeak: this.firstPeak,
            secondPeak: this.secondPeak,
            card: this.viewedStep,
            furthest: this.furthestViewed,
          })
        );
      } else {
        sessionStorage.removeItem(IN_PROGRESS_KEY);
      }
    } catch {
      // Storage refused: a reload simply forgets the tutorial.
    }
  }
}
