/**
 * What a tutorial lesson is: a short build or a short analysis, written as
 * data so one engine can follow every one of them.
 *
 * The letters in a lesson are *roles*, not joint ids. The learner's drawing
 * names its joints however it likes, and the engine binds each role to the
 * joint that plays it (`lesson-progress.ts`), so the card can say "Joint C"
 * about whatever the learner's third joint is actually called.
 */

export type LessonId =
  | 'four-bar'
  | 'slider-crank'
  | 'slotted-lever'
  | 'scotch-yoke'
  | 'cylinder-link'
  | 'bell-crank'
  | 'six-bar'
  | 'kinematic'
  | 'force';

/** The catalog's three shelves, in the order they are shown. */
export type LessonSection = 'linkages' | 'slides' | 'analysis';

export const LESSON_SECTIONS: readonly { id: LessonSection; title: string }[] = [
  { id: 'linkages', title: 'Linkages' },
  { id: 'slides', title: 'Slides and Slots' },
  { id: 'analysis', title: 'Analysis' },
];

/** A role in a lesson: a joint letter, or `drive` for a cylinder's sealed joint. */
export type Role = string;

/** The control a task uses, named with the Edit panel's own icon and word. */
export interface TaskControl {
  icon: string;
  label: string;
  /** A Material font ligature rather than one of the app's own SVG icons. */
  font?: boolean;
  iconOnly?: boolean;
}

/**
 * Something the learner does once, which the drawing cannot show afterwards:
 * pressing Play, dragging, undoing. The tutorial watches for it while the step
 * is open and remembers that it happened.
 */
export type TutorialEvent =
  'play' | 'pause' | 'stop' | 'drag' | 'undo' | 'redo' | 'scrub' | 'marker' | 'setup-open';

/** A task the drawing itself answers: done while the drawing says so. */
export type DrawingTask =
  | { kind: 'add-link'; at: Role; to: Role }
  | { kind: 'attach-link'; at: Role; to: Role }
  | { kind: 'ground'; at: Role }
  | { kind: 'draw-disc'; on: readonly [Role, Role] }
  | { kind: 'input'; at: Role }
  | { kind: 'trace-velocity'; at: Role }
  | { kind: 'joint-type'; at: Role; type: 'pin-in-slot' | 'prismatic' | 'welded' }
  | { kind: 'place-in-slot'; at: Role; on: readonly [Role, Role] }
  | { kind: 'attach-cylinder'; at: Role; to: Role }
  | { kind: 'tracer'; on: readonly [Role, Role]; to: Role }
  | { kind: 'force'; on: readonly [Role, Role] }
  | { kind: 'flip-force'; on: readonly [Role, Role] }
  | { kind: 'double-load'; on: readonly [Role, Role] };

/** The graph reading discussed on the current card. */
export type TutorialReading = 'velocity-y-max' | 'speed-max' | 'speed-min' | 'torque-max';

/** A task that happens at a moment, kept once seen while its step is open. */
export type MomentTask =
  | { kind: 'event'; event: TutorialEvent; target?: Role }
  | { kind: 'mode'; tab: 'kinematic' | 'force' | 'edit' }
  | {
      kind: 'select';
      at: Role;
      graph?: 'position' | 'velocity' | 'torque';
      reading?: TutorialReading;
    }
  | { kind: 'select'; graph: 'link'; on: readonly [Role, Role]; reading?: never };

export type TaskSpec = (DrawingTask | MomentTask) & {
  /** The one direction line the card shows, with `{A}` and `{AB}` filled in. */
  say: string;
  control?: TaskControl;
};

export interface LessonStep {
  title: string;
  observe?: string;
  /** One line saying why this step matters, not how to do it. */
  why: string;
  /** One optional line of advice; `{multiSelect}` and `{menu}` are filled in. */
  tip?: string;
  tasks: readonly TaskSpec[];
}

/** The drawings a lesson can start from instead of a bare grid. */
export type StartDrawingId =
  'scotch-yoke' | 'cylinder-link' | 'bell-crank' | 'running-four-bar' | 'running-slider-crank';

export interface Lesson {
  id: LessonId;
  title: string;
  section: LessonSection;
  /** One line for the catalog card. */
  blurb: string;
  /** Badge on the catalog card. */
  badge?: string;
  minutes: number;
  /** Whether the catalog has a motion preview as well as its still. */
  animatedPreview?: boolean;
  /** A partly built drawing to begin from; a bare grid when absent. */
  start?: StartDrawingId;
  /**
   * Where each role sits in the canonical build. Placement and the card's
   * mini render are fitted from these onto the learner's own joints.
   */
  points: Readonly<Record<Role, readonly [number, number]>>;
  /** Links of the finished build, as pairs of roles for the step guides. */
  shape: readonly (readonly [Role, Role])[];
  steps: readonly LessonStep[];
  /** What the summary says was learned, one short line each. */
  learned: readonly string[];
  /**
   * Roles grounding would freeze. Grounding one is the commonest way off the
   * script, so the card says so and names the control that undoes it.
   */
  mustMove?: readonly Role[];
}

export const MOMENT_KINDS: ReadonlySet<TaskSpec['kind']> = new Set(['event', 'mode', 'select']);

export function isMomentTask(task: TaskSpec): task is MomentTask & TaskSpec {
  return MOMENT_KINDS.has(task.kind);
}

export const LESSON_STEP_LAYOUTS = {
  fourBarStepLayout: 2,
  forceStepLayout: 2,
  scotchYokeStepLayout: 2,
};

export type SavedLessonLayouts = Partial<typeof LESSON_STEP_LAYOUTS>;

/** Keep saved checkpoints aligned with the lesson and the history available after reload. */
export function restoreLessonMoments(
  lesson: Lesson,
  moments: Set<string>,
  layouts: SavedLessonLayouts
): void {
  if (
    lesson.id === 'four-bar' &&
    layouts.fourBarStepLayout !== LESSON_STEP_LAYOUTS.fourBarStepLayout
  ) {
    const played = moments.delete('3:2');
    const stopped = moments.delete('3:4');
    moments.delete('3:3');
    moments.delete('4:2');
    if (played) moments.add('3:1');
    if (stopped) moments.add('3:2');
  }
  if (lesson.id === 'force' && layouts.forceStepLayout !== LESSON_STEP_LAYOUTS.forceStepLayout) {
    // Step 5 used to be a drag exercise. Move the saved torque comparison
    // from Step 6 into its place without carrying over the drag checkpoints.
    for (let task = 0; task < 4; task++) moments.delete(`4:${task}`);
    for (let task = 0; task < 2; task++) {
      if (moments.delete(`5:${task}`)) moments.add(`4:${task}`);
    }
  }
  if (
    lesson.id === 'scotch-yoke' &&
    layouts.scotchYokeStepLayout !== LESSON_STEP_LAYOUTS.scotchYokeStepLayout
  ) {
    // Play moved from the second step to the third when the disc step was added.
    if (moments.delete('1:2')) moments.add('2:1');
  }
  // Undo history cannot survive a reload, so an unfinished exercise needs a fresh edit.
  lesson.steps.forEach((step, index) => {
    const awaitingHistory = step.tasks.some(
      (task, at) =>
        task.kind === 'event' &&
        (task.event === 'undo' || task.event === 'redo') &&
        !moments.has(`${index}:${at}`)
    );
    if (awaitingHistory) step.tasks.forEach((_, at) => moments.delete(`${index}:${at}`));
  });
}
