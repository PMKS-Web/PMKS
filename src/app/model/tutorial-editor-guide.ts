import { Joint } from './joint';
import { Link } from './link';
import { MODEL_SCALE } from './render-scale';
import type { Cylinder } from './cylinder';
import type { ShortcutId } from '../services/keyboard-shortcuts.service';
import type { JointType } from './joint-type';
import type { BuildAction } from './tutorial-lessons/builds';

export const TUTORIAL_START_MOVE_REFUSAL = {
  short: 'Tutorial',
  long: 'Finish the tutorial or close it to change the start pose.',
};

/** Targets on the current drawing that a guided step can change. */
export interface TutorialEditorGuide {
  action: BuildAction | 'observe' | 'review' | 'correction';
  joints?: readonly Joint[];
  correction?: 'ground' | 'type';
  correctionCylinder?: Cylinder;
  link?: Link;
  angleJoint?: Joint;
  slotJoint?: Joint;
  slotLink?: Link;
  mergeJoint?: Joint;
  closeFrom?: Joint;
  dragJoints?: readonly Joint[];
}

export function guidedJointType(guide: TutorialEditorGuide): JointType | undefined {
  switch (guide.action) {
    case 'correction':
      return guide.correction === 'type' ? 'revolute' : undefined;
    case 'weld':
      return 'welded';
    case 'slider':
      return 'pin-in-slot';
    case 'prismatic':
      return 'prismatic';
    default:
      return undefined;
  }
}

export function guidedGrounding(
  guide: TutorialEditorGuide,
  grounded: boolean,
  selection: readonly unknown[]
): boolean {
  const expected = grounded
    ? guide.action === 'correction' && guide.correction === 'ground'
    : guide.action === 'ground';
  return (
    expected &&
    selection.length > 0 &&
    selection.every((part) => guide.joints?.some((joint) => joint === part))
  );
}

export function guidedCreation(
  guide: TutorialEditorGuide | undefined,
  kind: 'bar' | 'cylinder',
  clicked: unknown
): boolean {
  if (!guide) return true;
  const target = clicked instanceof Joint || clicked instanceof Link ? clicked : undefined;
  if (kind === 'cylinder') {
    return (
      guide.action === 'cylinder' &&
      !!target &&
      (guide.link === target || guide.joints?.some((joint) => joint === target) === true)
    );
  }
  if (guide.action === 'bar') return target === undefined;
  return guide.action === 'attach' && guide.joints?.some((joint) => joint === target) === true;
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

export function tutorialPlacement(
  guide: TutorialEditorGuide | undefined,
  { kind, source, target, grid, start, end }: CreationAttempt
): 'cancel' | 'retry' | undefined {
  if (!guide) return undefined;
  if (!guidedCreation(guide, kind, source)) return 'cancel';
  const joining =
    target && guide.mergeJoint === target && (!guide.closeFrom || guide.closeFrom === source);
  if (
    (!grid && !joining) ||
    (target && !joining) ||
    !start ||
    Math.hypot(start.x - end.x, start.y - end.y) < 0.01 * MODEL_SCALE
  ) {
    return 'retry';
  }
  return undefined;
}

export function guidedDrag(
  guide?: TutorialEditorGuide,
  joint?: Joint,
  continuing = false
): boolean {
  return (
    !guide ||
    (!!joint &&
      (guide.slotJoint === joint ||
        guide.dragJoints?.includes(joint) === true ||
        (continuing && guide.action !== 'review')))
  );
}

export function tutorialDropRefusal(
  guide: TutorialEditorGuide | undefined,
  joint: Joint,
  target: Joint | undefined,
  slotLink: Link | undefined,
  noSnap: boolean
): string | undefined {
  if (!guide) return undefined;
  if (guide.slotJoint === joint) {
    return !noSnap && slotLink && slotLink === guide.slotLink
      ? undefined
      : 'Drop the joint along the indicated link, away from its end joints.';
  }
  return target || slotLink ? 'Keep the joints separate while adjusting the linkage.' : undefined;
}

export function guidedShortcut(guide: TutorialEditorGuide | undefined, id: ShortcutId): boolean {
  return !guide || id === 'edit.deselect' || id === 'history.undo' || id === 'history.redo';
}
