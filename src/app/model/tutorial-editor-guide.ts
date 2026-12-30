import { Joint } from './joint';
import { Link } from './link';
import { MODEL_SCALE } from './render-scale';
import type { JointType } from './joint-type';

export const TUTORIAL_START_MOVE_REFUSAL = {
  short: 'close the tutorial',
  long: 'Finish the tutorial or close it to change the start pose.',
};

/**
 * What a tutorial step steers: the one thing it asks the learner to create or
 * switch on, and the joints it is about.
 *
 * Deliberately narrow. Undo, Delete, dragging, typed numbers and turning a
 * switch *off* are never refused here, because the app never refuses them and
 * a tutorial that does teaches the wrong habit. What it refuses is a new part
 * or a switch the step did not ask for, and every refusal says why
 * (`tutorialRefusal`), so a grayed control is never a mystery.
 */
export interface TutorialEditorGuide {
  action:
    | 'bar'
    | 'attach'
    | 'ground'
    | 'draw-disc'
    | 'input'
    | 'trace-velocity'
    | 'joint-type'
    | 'slot'
    | 'cylinder'
    | 'tracer'
    | 'force'
    | 'observe'
    | 'review'
    | 'correction';
  jointType?: JointType;
  joints?: readonly Joint[];
  link?: Link;
  slotJoint?: Joint;
  slotLink?: Link;
}

/** Why a control the step did not ask for is grayed: the hover reason every one of them gives. */
export function tutorialRefusal(guide: TutorialEditorGuide): { short: string; long: string } {
  if (guide.action === 'review') {
    return { short: 'step complete', long: 'This step is complete. Choose Next to continue.' };
  }
  if (guide.action === 'correction') {
    return {
      short: 'fix the drawing',
      long: 'Fix the problem the tutorial card describes first.',
    };
  }
  return {
    short: 'not this step',
    long: 'Not part of this tutorial step. Follow the card, or close the tutorial to use it.',
  };
}

export function guidedVelocity(guide: TutorialEditorGuide | undefined, part: unknown): boolean {
  return (
    guide?.action === 'trace-velocity' && part instanceof Joint && !!guide.joints?.includes(part)
  );
}

export function guidedJointType(guide: TutorialEditorGuide): JointType | undefined {
  return guide.action === 'joint-type' ? guide.jointType : undefined;
}

/**
 * Whether Grounded may be switched for this selection. Off always may: it is
 * how a learner takes back a ground, and refusing it left Undo as the only way.
 */
export function guidedGrounding(
  guide: TutorialEditorGuide,
  grounded: boolean,
  selection: readonly unknown[]
): boolean {
  if (grounded) return true;
  return (
    guide.action === 'ground' &&
    selection.length > 0 &&
    selection.every((part) => guide.joints?.some((joint) => joint === part))
  );
}

/** Whether Driven Input may be switched on this joint; off always may. */
export function guidedInput(guide: TutorialEditorGuide, joint: unknown, on: boolean): boolean {
  if (on) return true;
  return guide.action === 'input' && guide.joints?.some((one) => one === joint) === true;
}

export function guidedCreation(
  guide: TutorialEditorGuide | undefined,
  kind: 'bar' | 'cylinder' | 'tracer' | 'force' | 'slot',
  clicked: unknown
): boolean {
  if (!guide) return true;
  const target = clicked instanceof Joint || clicked instanceof Link ? clicked : undefined;
  switch (kind) {
    case 'cylinder':
      return guide.action === 'cylinder' && guide.joints?.some((one) => one === target) === true;
    case 'tracer':
    case 'force':
      return guide.action === kind && (!guide.link || guide.link === target);
    case 'slot':
      return guide.action === 'slot' && guide.slotJoint === target;
    case 'bar':
      if (guide.action === 'bar') return target === undefined;
      return guide.action === 'attach' && guide.joints?.some((one) => one === target) === true;
  }
}

type EditorPoint = { x: number; y: number };

export interface CreationAttempt {
  kind: 'bar' | 'cylinder';
  source?: Joint | Link;
  target?: Joint;
  grid: boolean;
  start?: EditorPoint;
  end: EditorPoint;
}

/**
 * A new link's far end landing on an existing part merges into it, which is
 * how a four-bar closes into a triangle by accident. During a step that adds
 * a link, the far end goes on the grid; a click on a part asks again.
 */
export function tutorialPlacement(
  guide: TutorialEditorGuide | undefined,
  { kind, source, target, grid, start, end }: CreationAttempt
): 'cancel' | 'retry' | undefined {
  if (!guide) return undefined;
  if (!guidedCreation(guide, kind, source)) return 'cancel';
  if (
    !grid ||
    target ||
    !start ||
    Math.hypot(start.x - end.x, start.y - end.y) < 0.01 * MODEL_SCALE
  ) {
    return 'retry';
  }
  return undefined;
}
