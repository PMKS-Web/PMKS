import type { Cylinder } from '../cylinder';
import { Joint, PrisJoint, RealJoint } from '../joint';
import type { Force } from '../force';
import type { Link, RealLink } from '../link';
import { isMomentTask, type DrawingTask, type Lesson, type Role, type TaskSpec } from './lesson';
import { fourBarProgress } from './four-bar';

/**
 * Which of a lesson's drawing tasks this drawing has done, and which joint
 * plays each of the lesson's roles.
 *
 * Read off the drawing every time rather than counted, so an undo takes the
 * learner back to the step it undid and a learner who builds in another order
 * is followed rather than refused. The roles are found by search: a new link
 * may have been drawn from either end, and a stray bar must not hide the one
 * the lesson is about.
 */

/** What the engine needs to know about the drawing, kept apart from the services. */
export interface LessonDrawing {
  /** Every joint, for the four-bar's own reading and for seeding roles by name. */
  joints: readonly Joint[];
  /** All links, as the drawing holds them. */
  allLinks: readonly Link[];
  /** The ordinary bars and plates: leaves of welded bodies, no cylinder members. */
  links: readonly RealLink[];
  cylinders: readonly Cylinder[];
  forces: readonly Force[];
  velocityShown?(joint: RealJoint): boolean;
  rootOf(link: Link): Link | undefined;
}

export type Roles = Readonly<Record<Role, RealJoint | undefined>>;

export interface LessonCorrection {
  message: string;
  joint?: RealJoint;
  restore?: boolean;
}

export interface DrawingProgress {
  /** For every task of every step, in order: done, as far as the drawing can say. */
  done: readonly (readonly boolean[])[];
  roles: Roles;
  correction?: LessonCorrection;
}

const realJoints = (link: Link): RealJoint[] =>
  link.joints.filter((joint): joint is RealJoint => joint instanceof RealJoint);

export function linkBetween(
  links: readonly RealLink[],
  a?: RealJoint,
  b?: RealJoint
): RealLink | undefined {
  if (!a || !b) return undefined;
  return links.find((link) => link.joints.includes(a) && link.joints.includes(b));
}

/** A slot on `carrier`, between `a` and `b` in either order. */
export function slotOn(
  joint: Joint | undefined,
  carrier: Link | undefined,
  a: RealJoint | undefined,
  b: RealJoint | undefined
): boolean {
  return (
    joint instanceof PrisJoint &&
    !!carrier &&
    !!a &&
    !!b &&
    joint.isSlotWellFormed &&
    joint.carrier === carrier &&
    ((joint.slotJointA === a && joint.slotJointB === b) ||
      (joint.slotJointA === b && joint.slotJointB === a))
  );
}

/**
 * The roles a partly built start drawing already has, found by fixture ID.
 *
 * Only the roles no task creates: a role a task binds is the learner's to make,
 * and seeding it would let a joint that merely has the letter stand in for
 * the one the step asks for.
 */
export function seededRoles(lesson: Lesson, joints: readonly Joint[]): Record<Role, RealJoint> {
  if (!lesson.start) return {};
  const made = new Set<Role>();
  for (const step of lesson.steps) {
    for (const task of step.tasks) {
      if ('to' in task && task.to) made.add(task.to);
      if (task.kind === 'add-link') made.add(task.at);
    }
  }
  const seeds: Record<Role, RealJoint> = {};
  for (const role of Object.keys(lesson.points)) {
    if (made.has(role)) continue;
    const joint = joints.find(
      (one): one is RealJoint => one instanceof RealJoint && one.id === role
    );
    if (joint) seeds[role] = joint;
  }
  return seeds;
}

interface FlatTask {
  step: number;
  index: number;
  task: DrawingTask;
}

interface Walk {
  done: Map<string, boolean>;
  roles: Record<Role, RealJoint | undefined>;
  score: number;
}

const key = (step: number, index: number) => `${step}:${index}`;

export function progressOfLesson(lesson: Lesson, drawing: LessonDrawing): DrawingProgress {
  if (lesson.id === 'four-bar') return fourBarProgress(lesson, drawing);

  const seeds = seededRoles(lesson, drawing.joints);
  const missing = missingStarter(lesson, seeds, drawing);
  const flat: FlatTask[] = [];
  lesson.steps.forEach((step, stepIndex) =>
    step.tasks.forEach((task, index) => {
      if (!isMomentTask(task)) flat.push({ step: stepIndex, index, task: task as DrawingTask });
    })
  );

  const best = walk(
    flat,
    0,
    drawing,
    {
      done: new Map(),
      roles: seeds,
      score: 0,
    },
    Infinity
  );

  const done = lesson.steps.map((step, stepIndex) =>
    step.tasks.map((_, index) => best.done.get(key(stepIndex, index)) === true)
  );
  return {
    done,
    roles: best.roles,
    correction: missing ?? correctionFor(lesson, best.roles),
  };
}

// Tasks describe what the learner adds. Check the parts supplied by the lesson too.
function missingStarter(
  lesson: Lesson,
  seeds: Roles,
  drawing: LessonDrawing
): LessonCorrection | undefined {
  if (!lesson.start) return;
  const restore = {
    restore: true,
    message: 'The starting mechanism has changed. Use Undo or restart this tutorial to restore it.',
  };
  const made = new Set(
    lesson.steps.flatMap((step) => step.tasks.flatMap((task) => ('to' in task ? [task.to] : [])))
  );
  if (Object.keys(lesson.points).some((role) => !made.has(role) && !seeds[role])) return restore;
  for (const [a, b] of lesson.shape) {
    if (made.has(a) || made.has(b)) continue;
    const first = seeds[a],
      second = seeds[b];
    if (
      !linkBetween(drawing.links, first, second) &&
      !drawing.cylinders.some(
        (c) =>
          (c.mountA === first && c.mountB === second) || (c.mountA === second && c.mountB === first)
      )
    )
      return restore;
  }
  if (lesson.start === 'cylinder-link' && !seeds['A']?.ground) return restore;
  const slider = seeds['C'];
  if (lesson.start === 'running-slider-crank' && !(slider instanceof PrisJoint && slider.rotates))
    return restore;
  if (
    lesson.start === 'scotch-yoke' &&
    !(seeds['B'] instanceof PrisJoint && seeds['B'].isSlotWellFormed)
  )
    return restore;
  if (
    lesson.start === 'bell-crank' &&
    (!seeds['B']?.ground || !seeds['A']?.ground || !drawing.cylinders.some((c) => c.seal.input))
  )
    return restore;
  if (
    lesson.start.startsWith('running-') &&
    (!seeds['A']?.input ||
      !seeds['A']?.ground ||
      !seeds[lesson.start === 'running-four-bar' ? 'D' : 'C']?.ground)
  )
    return restore;
  return undefined;
}

/**
 * Follow the tasks in order, branching wherever a task could bind its role to
 * more than one joint, and keep the branch that gets furthest.
 *
 * A task that fails closes its step: later steps are not read at all, so a
 * drawing that happens to satisfy step four is not credited with it while
 * step two is still open. Tasks in the same step are read independently, so
 * grounding the second end first still counts.
 */
function walk(
  flat: readonly FlatTask[],
  at: number,
  drawing: LessonDrawing,
  state: Walk,
  blockedStep: number
): Walk {
  for (let i = at; i < flat.length; i++) {
    const { step, index, task } = flat[i];
    if (step > blockedStep) break;
    const candidates = bindingsFor(task, state.roles, drawing);
    if (candidates === undefined) {
      const ok = satisfied(task, state.roles, drawing);
      state.done.set(key(step, index), ok);
      if (ok) state.score++;
      else blockedStep = Math.min(blockedStep, step);
      continue;
    }
    if (candidates.length === 0) {
      state.done.set(key(step, index), false);
      blockedStep = Math.min(blockedStep, step);
      continue;
    }
    let best: Walk | undefined;
    for (const bound of candidates) {
      const branch = walk(
        flat,
        i + 1,
        drawing,
        {
          done: new Map(state.done).set(key(step, index), true),
          roles: { ...state.roles, ...bound },
          score: state.score + 1,
        },
        blockedStep
      );
      if (!best || branch.score > best.score) best = branch;
    }
    return best!;
  }
  return state;
}

/**
 * The ways a task could bind the role it creates, or `undefined` for a task
 * that binds nothing and is simply true or false.
 */
function bindingsFor(
  task: DrawingTask,
  roles: Roles,
  { links, cylinders }: LessonDrawing
): Record<Role, RealJoint>[] | undefined {
  const bound = new Set(Object.values(roles).filter(Boolean));
  switch (task.kind) {
    case 'add-link':
      return links.flatMap((link) => {
        const pins = realJoints(link);
        if (pins.length !== 2 || pins.some((pin) => bound.has(pin))) return [];
        return [
          { [task.at]: pins[0], [task.to]: pins[1] },
          { [task.at]: pins[1], [task.to]: pins[0] },
        ];
      });
    case 'attach-link': {
      const from = roles[task.at];
      if (!from) return [];
      return links.flatMap((link) => {
        const pins = realJoints(link);
        if (!pins.includes(from)) return [];
        return pins.filter((pin) => !bound.has(pin)).map((pin) => ({ [task.to]: pin }));
      });
    }
    case 'attach-cylinder': {
      const from = roles[task.at];
      if (!from) return [];
      return cylinders.flatMap((part) => {
        const ends = [part.mountA, part.mountB];
        const at = ends.indexOf(from);
        const free = ends[1 - at];
        if (at < 0 || !(free instanceof RealJoint) || bound.has(free)) return [];
        return [{ [task.to]: free, drive: part.seal }];
      });
    }
    case 'tracer': {
      const [a, b] = task.on.map((role) => roles[role]);
      const link = linkBetween(links, a, b);
      if (!link) return [];
      return realJoints(link)
        .filter((joint) => !bound.has(joint))
        .map((joint) => ({ [task.to]: joint }));
    }
    default:
      return undefined;
  }
}

function satisfied(task: DrawingTask, roles: Roles, drawing: LessonDrawing): boolean {
  switch (task.kind) {
    case 'ground':
      return !!roles[task.at]?.ground;
    case 'input':
      return !!roles[task.at]?.input;
    case 'trace-velocity': {
      const joint = roles[task.at];
      return !!joint && !!drawing.velocityShown?.(joint);
    }
    case 'joint-type': {
      const joint = roles[task.at];
      if (task.type === 'welded') return !!joint?.isWelded;
      return joint instanceof PrisJoint && joint.rotates === (task.type === 'pin-in-slot');
    }
    case 'place-in-slot': {
      const joint = roles[task.at];
      const [a, b] = task.on.map((role) => roles[role]);
      const leaf = linkBetween(drawing.links, a, b);
      return (
        joint instanceof PrisJoint &&
        joint.rotates &&
        slotOn(joint, leaf && drawing.rootOf(leaf), a, b)
      );
    }
    case 'force':
    case 'flip-force':
    case 'double-load': {
      const link = linkOf(task.on, roles, drawing);
      return (
        !!link &&
        drawing.forces.some(
          (force) =>
            onBody(force.link, link, drawing.rootOf(link)) &&
            (task.kind === 'force' ||
              (task.kind === 'flip-force' ? !force.arrowOutward : Math.abs(force.mag - 2) < 1e-6))
        )
      );
    }
    default:
      return false;
  }
}

function linkOf(
  on: readonly [Role, Role],
  roles: Roles,
  drawing: LessonDrawing
): RealLink | undefined {
  return linkBetween(drawing.links, roles[on[0]], roles[on[1]]);
}

/** The same body, whether the force names the leaf or the welded whole. */
export function onBody(target: Link | undefined, leaf: Link, root?: Link): boolean {
  return !!target && (target === leaf || target === root);
}

/**
 * The one way off the script worth stopping for: a joint the lesson needs
 * moving has been grounded, which freezes the mechanism later with no word of
 * why.
 */
function correctionFor(lesson: Lesson, roles: Roles): LessonCorrection | undefined {
  for (const role of lesson.mustMove ?? []) {
    const joint = roles[role];
    if (joint?.ground) {
      return {
        joint,
        message: `Joint ${joint.name} needs to move. Turn off Grounded for Joint ${joint.name}.`,
      };
    }
  }
  return undefined;
}

/** The task's own words with the learner's joint and link names in them. */
export function fillNames(text: string, roles: Roles, links: readonly RealLink[]): string {
  return text.replace(/\{([A-Za-z]+)\}/g, (_, role: string) => {
    if (role.length === 2) {
      const link = linkBetween(links, roles[role[0]], roles[role[1]]);
      return link?.name ?? role;
    }
    return roles[role]?.name ?? role;
  });
}

export type { TaskSpec };

/** One task as the card shows it: its words with this drawing's names, and whether it is done. */
export interface TaskView {
  spec: TaskSpec;
  before: string;
  after: string;
  done: boolean;
}

/** Split the sentence at the control so the card can show its icon inline. */
export function taskView(
  spec: TaskSpec,
  roles: Roles,
  links: readonly RealLink[],
  done: boolean,
  phone: boolean
): TaskView {
  const say = phone ? (spec.phoneSay ?? spec.say) : spec.say;
  const label = spec.control?.label;
  const at = label ? say.indexOf(label) : -1;
  return {
    spec,
    done,
    before: fillNames(at < 0 ? say : say.slice(0, at), roles, links),
    after: at < 0 ? '' : fillNames(say.slice(at + label!.length), roles, links),
  };
}
