import { Cylinder } from '../cylinder';
import { Joint, PrisJoint, RealJoint } from '../joint';
import { Link, RealLink } from '../link';
import { BuildStep, TutorialBuild } from './builds';

type Joints = Record<string, RealJoint | undefined>;
export interface BuildProgress {
  step: number;
  joints: Joints;
  reversedCylinder?: boolean;
  correction?: {
    message: string;
    joint?: RealJoint;
    kind?: 'ground' | 'type';
    cylinder?: Cylinder;
  };
}

const realJoints = (link: RealLink): RealJoint[] =>
  link.joints.filter((joint): joint is RealJoint => joint instanceof RealJoint);

function movingBarEnds(link: RealLink): RealJoint[] {
  const joints = realJoints(link);
  let ends = joints.slice(0, 2);
  let longest = 0;
  for (const [index, a] of joints.entries()) {
    for (const b of joints.slice(index + 1)) {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length <= longest) continue;
      longest = length;
      ends = [a, b];
    }
  }
  return ends;
}

export function buildLink(
  links: readonly RealLink[],
  a?: RealJoint,
  b?: RealJoint
): RealLink | undefined {
  if (!a || !b) return undefined;
  return links.find((link) => link.joints.includes(a) && link.joints.includes(b));
}

/**
 * Match the longest completed prefix of the build. The letters in the script
 * are roles. Matching connected parts lets the guide survive extra bars,
 * changed joint letters, and the joint replacements made by Joint Type.
 */
export function progressOfBuild(
  build: TutorialBuild,
  links: readonly RealLink[],
  cylinders: readonly Cylinder[],
  rootOf: (link: Link) => Link | undefined
): BuildProgress {
  let best: BuildProgress = { step: 1, joints: {} };
  const sliderChains = new Map<string, BuildProgress>();
  for (const link of links) {
    const [a, b] = build.id === 'crosshead' ? movingBarEnds(link) : realJoints(link);
    if (!a || !b) continue;
    for (const joints of [
      { A: a, B: b },
      { A: b, B: a },
    ]) {
      const candidate = follow(build, links, cylinders, rootOf, joints, 2);
      if (build.id === 'slider' && candidate.joints['C']) {
        const key = sliderChainKey(candidate.joints);
        const current = sliderChains.get(key);
        // A working input identifies a rebuilt crank even if its link is newer.
        // Before there is an input, order keeps a slot on the wrong end from
        // silently reversing the lesson.
        if (!current || sliderRoleEvidence(candidate) > sliderRoleEvidence(current)) {
          sliderChains.set(key, candidate);
        }
        continue;
      }
      if (
        candidate.step > best.step ||
        (candidate.step === best.step && candidate.reversedCylinder && !best.reversedCylinder)
      ) {
        best = candidate;
      }
      if (best.step > build.stepCount) return withCorrection(build, best, cylinders, links);
    }
  }
  for (const candidate of sliderChains.values()) {
    if (candidate.step > best.step) best = candidate;
  }
  return withCorrection(build, best, cylinders, links);
}

function sliderRoleEvidence(progress: BuildProgress): number {
  const { A: crank, C: slider } = progress.joints;
  return crank?.input && !(crank instanceof PrisJoint) ? (slider instanceof PrisJoint ? 2 : 1) : 0;
}

function sliderChainKey({ A: a, B: b, C: c }: Joints): string {
  return [b!.id, ...[a!.id, c!.id].sort()].join(':');
}

function withCorrection(
  build: TutorialBuild,
  progress: BuildProgress,
  cylinders: readonly Cylinder[],
  links: readonly RealLink[]
): BuildProgress {
  const correction = buildCorrection(build, progress, cylinders, links);
  return correction ? { ...progress, correction } : progress;
}

function buildCorrection(
  build: TutorialBuild,
  { joints, step, reversedCylinder }: BuildProgress,
  cylinders: readonly Cylinder[],
  links: readonly RealLink[]
): BuildProgress['correction'] {
  const action = build.steps[step - 1];
  const target = action && joints[action.at];
  if (action?.fromBar && cylinders.length) {
    const bar = buildLink(links, joints['A'], joints['B']);
    const touchingBar = cylinders.find(({ mountA, mountB }) =>
      [mountA, mountB].some((mount) => bar?.joints.includes(mount))
    );
    const problem = reversedCylinder
      ? 'The barrel is attached to the moving link.'
      : touchingBar
        ? 'The cylinder is attached to the wrong joint.'
        : 'The cylinder is separate from the moving link.';
    return {
      message: `${problem} Undo its placement or open the menu on the cylinder and choose Delete Cylinder. Then choose Cylinder under Attach at the middle of the moving link.`,
      cylinder: touchingBar ?? cylinders[0],
    };
  }
  if (action?.action === 'cylinder' && target && cylinders.length) {
    const attachedElsewhere = cylinders.find(({ mountA, mountB }) =>
      Object.values(joints).some((joint) => joint === mountA || joint === mountB)
    );
    const problem = attachedElsewhere
      ? 'A cylinder is attached to the wrong joint.'
      : 'The cylinder is separate from the link.';
    return {
      message: `${problem} Undo its placement or open the menu on the cylinder and choose Delete Cylinder. Then choose Cylinder under Attach on joint ${target.name}.`,
      cylinder: attachedElsewhere ?? cylinders[0],
    };
  }

  if (build.id === 'crosshead') {
    const grounded = [joints['A'], joints['B'], joints['C']].find((joint) => joint?.ground);
    if (grounded) return removeExtraGround(grounded, 'The moving link needs to stay free.');
  }

  if (build.id === 'slider' && joints['C']) {
    const { A: crank, B: middle } = joints;
    if (middle?.ground) return removeExtraGround(middle, 'The middle joint needs to move.');
    const wrongType = [crank, middle].find(
      (joint) => joint instanceof PrisJoint || joint?.isWelded
    );
    if (wrongType) {
      return {
        joint: wrongType,
        kind: 'type',
        message: `Select joint ${wrongType.name} and set Joint Type to Revolute. The slot belongs on joint ${joints['C'].name}.`,
      };
    }
  }
  if (build.id === 'slot' || build.id === 'saw') {
    const { A: base, B: pin, C: anchor, D: other } = joints;
    if (action?.action === 'bar') {
      const crank = buildLink(links, base, pin);
      const shared = [pin, base].find(
        (joint) => joint && links.some((link) => link !== crank && link.joints.includes(joint))
      );
      if (shared) {
        return {
          message:
            'The two links share an end joint. Undo until they are separate. If Undo removed the second link, add it again on the grid. Then drag the end joint of the first link onto the middle of the second link.',
        };
      }
    }
    if (anchor && pin?.ground) return removeExtraGround(pin, 'This joint needs to slide.');
    if (build.id === 'saw') {
      const groundedTip = [other, joints['E']].find((joint) => joint?.ground);
      if (groundedTip) return removeExtraGround(groundedTip, 'This end moves with the saw blade.');
    }
    if (anchor?.ground && other?.ground) {
      return removeExtraGround(other, 'The link with the slot needs one end free to move.');
    }
  }

  if (build.id === 'cylinder' && joints['drive'] && joints['B']?.ground) {
    return removeExtraGround(joints['B'], 'The cylinder needs to move this joint.');
  }
  return undefined;
}

function removeExtraGround(
  joint: RealJoint,
  why: string
): NonNullable<BuildProgress['correction']> {
  return {
    joint,
    kind: 'ground',
    message: `${why} Turn off Grounded for joint ${joint.name}.`,
  };
}

function follow(
  build: TutorialBuild,
  links: readonly RealLink[],
  cylinders: readonly Cylinder[],
  rootOf: (link: Link) => Link | undefined,
  joints: Joints,
  step: number
): BuildProgress {
  // One past the last card means the final input was added.
  while (step <= build.stepCount) {
    const action = build.steps[step - 1];
    if (action.action === 'attach' || action.action === 'bar') {
      const candidates = linkMoves(links, joints, action, build.id === 'saw');
      if (!candidates.length) break;

      return candidates
        .map((move) => follow(build, links, cylinders, rootOf, { ...joints, ...move }, step + 1))
        .reduce((best, candidate) => (candidate.step > best.step ? candidate : best));
    }
    if (action.action === 'cylinder') {
      const { A: a, B: b } = joints;
      const bar = action.fromBar ? buildLink(links, a, b) : undefined;
      const attached = (mount: Joint) =>
        action.fromBar
          ? mount !== a && mount !== b && !!bar?.joints.includes(mount)
          : mount === joints[action.at];
      const cylinder =
        cylinders.find((part) => attached(part.mountB)) ??
        cylinders.find((part) => attached(part.mountA));
      if (!cylinder) break;

      const reversedCylinder = !attached(cylinder.mountB);
      if (reversedCylinder && action.fromBar) return { step, joints, reversedCylinder };

      const freeEnd = reversedCylinder ? cylinder.mountB : cylinder.mountA;
      const attachedEnd = reversedCylinder ? cylinder.mountA : cylinder.mountB;
      if (!(freeEnd instanceof RealJoint) || !(attachedEnd instanceof RealJoint)) break;
      joints = {
        ...joints,
        [action.at]: attachedEnd,
        [action.to!]: freeEnd,
        drive: cylinder.seal,
      };
    } else if (!satisfied(action, joints, links, rootOf)) {
      break;
    }
    step++;
  }
  return { step, joints };
}

export function slotOn(
  joint: PrisJoint,
  carrier: Link | undefined,
  a: RealJoint | undefined,
  b: RealJoint | undefined
): boolean {
  return (
    !!carrier &&
    !!a &&
    !!b &&
    joint.isSlotWellFormed &&
    joint.carrier === carrier &&
    ((joint.slotJointA === a && joint.slotJointB === b) ||
      (joint.slotJointA === b && joint.slotJointB === a))
  );
}

function linkMoves(
  links: readonly RealLink[],
  joints: Joints,
  step: BuildStep,
  upright: boolean
): Joints[] {
  const bound = new Set(Object.values(joints));
  const at = joints[step.at];
  return links.flatMap((link) => {
    const pins = realJoints(link);
    if (step.action === 'attach') {
      if (!at || !pins.includes(at)) return [];
      return pins.filter((pin) => !bound.has(pin)).map((pin) => ({ [step.to!]: pin }));
    }

    if (pins.length !== 2 || pins.some((pin) => bound.has(pin))) return [];
    const fresh = pins;
    if (upright) fresh.sort((a, b) => a.y - b.y);
    // A freely drawn second link might have been drawn from either end.
    return [
      { [step.at]: fresh[0], [step.to!]: fresh[1] },
      { [step.at]: fresh[1], [step.to!]: fresh[0] },
    ];
  });
}

function satisfied(
  step: BuildStep,
  joints: Joints,
  links: readonly RealLink[],
  rootOf: (link: Link) => Link | undefined
): boolean {
  const joint = joints[step.at];
  switch (step.action) {
    case 'ground': {
      const other = joints[step.groundTogether!];
      const slot = step.horizontalSlot && joints[step.horizontalSlot];
      return (
        !!joint?.ground &&
        !!other?.ground &&
        (!step.horizontalSlot ||
          (slot instanceof PrisJoint && Math.abs(Math.sin(slot.slotAngle)) < 0.01))
      );
    }
    case 'input':
      return !!joint?.input;
    case 'weld':
      return !!joint?.isWelded;
    case 'slider':
      return joint instanceof PrisJoint && joint.rotates;
    case 'prismatic':
      return joint instanceof PrisJoint && !joint.rotates;
    case 'slot': {
      const { C: a, D: b } = joints;
      const leaf = buildLink(links, a, b);
      return (
        joint instanceof PrisJoint && joint.rotates && slotOn(joint, leaf && rootOf(leaf), a, b)
      );
    }
    default:
      return false;
  }
}
