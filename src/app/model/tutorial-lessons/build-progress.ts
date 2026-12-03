import { Cylinder } from '../cylinder';
import { PrisJoint, RealJoint } from '../joint';
import { RealLink } from '../link';
import { BuildStep, TutorialBuild } from './builds';

type Joints = Record<string, RealJoint | undefined>;
export interface BuildProgress {
  step: number;
  joints: Joints;
  reversedCylinder?: boolean;
  correction?: { message: string; joint?: RealJoint };
}

const realJoints = (link: RealLink): RealJoint[] =>
  link.joints.filter((joint): joint is RealJoint => joint instanceof RealJoint);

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
  cylinders: readonly Cylinder[]
): BuildProgress {
  let best: BuildProgress = { step: 1, joints: {} };
  const sliderChains = new Set<string>();
  for (const link of links) {
    const [a, b] = realJoints(link);
    if (!a || !b) continue;
    for (const joints of [
      { A: a, B: b },
      { A: b, B: a },
    ]) {
      const candidate = follow(build, links, cylinders, joints, 2);
      if (build.id === 'slider' && candidate.joints['C']) {
        // The first bar in a chain is the crank. A ground at the other end
        // must not let the same two links qualify with their roles swapped.
        const key = sliderChainKey(candidate.joints);
        if (sliderChains.has(key)) continue;
        sliderChains.add(key);
      }
      if (
        candidate.step > best.step ||
        (candidate.step === best.step && candidate.reversedCylinder && !best.reversedCylinder)
      ) {
        best = candidate;
      }
      if (best.step === build.stepCount) return withCorrection(build, best, cylinders, links);
    }
  }
  return withCorrection(build, best, cylinders, links);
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
  if (action?.action === 'cylinder' && target && cylinders.length) {
    if (reversedCylinder) {
      return {
        joint: target,
        message:
          'The barrel is attached to the press head. Undo and attach the rod end to the highlighted joint.',
      };
    }
    const attachedElsewhere = cylinders.some(({ mountA, mountB }) =>
      Object.values(joints).some((joint) => joint === mountA || joint === mountB)
    );
    const problem = attachedElsewhere
      ? 'A cylinder is attached to the wrong joint.'
      : 'The cylinder is separate from the link.';
    return {
      joint: target,
      message: `${problem} Undo or delete that cylinder, then use Attach → Cylinder on joint ${target.name}.`,
    };
  }

  if (build.id === 'crosshead') {
    const grounded = [joints['A'], joints['B'], joints['C']].find((joint) => joint?.ground);
    if (grounded) return removeExtraGround(grounded, 'The press head needs to move.');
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
        message: `Select joint ${wrongType.name} and set Joint Type to Revolute. The slot belongs on joint ${joints['C'].name}.`,
      };
    }
  }
  if (build.id === 'slot') {
    const { A: base, B: pin, C: anchor, D: other } = joints;
    if (action?.action === 'bar') {
      const crank = buildLink(links, base, pin);
      const shared = [pin, base].find(
        (joint) => joint && links.some((link) => link !== crank && link.joints.includes(joint))
      );
      if (shared) {
        return {
          joint: shared,
          message:
            'The crank and slotted link share a joint. Undo that connection, then drop the crank pin onto the middle of the slotted link.',
        };
      }
    }
    if (anchor && pin?.ground) return removeExtraGround(pin, 'The crank pin needs to slide.');
    if (anchor?.ground && other?.ground) {
      return removeExtraGround(other, 'The slotted link needs one free end.');
    }
  }

  if (build.id === 'cylinder' && joints['drive'] && joints['B']?.ground) {
    return removeExtraGround(joints['B'], 'The cylinder needs to move the rocker at this joint.');
  }
  return undefined;
}

function removeExtraGround(
  joint: RealJoint,
  why: string
): NonNullable<BuildProgress['correction']> {
  return {
    joint,
    message: `${why} Turn off Grounded for joint ${joint.name}.`,
  };
}

function follow(
  build: TutorialBuild,
  links: readonly RealLink[],
  cylinders: readonly Cylinder[],
  joints: Joints,
  step: number
): BuildProgress {
  while (step < build.stepCount) {
    const action = build.steps[step - 1];
    if (action.action === 'attach' || action.action === 'bar') {
      const candidates = linkMoves(links, joints, action);
      if (!candidates.length) break;

      return candidates
        .map((move) => follow(build, links, cylinders, { ...joints, ...move }, step + 1))
        .reduce((best, candidate) => (candidate.step > best.step ? candidate : best));
    }
    if (action.action === 'cylinder') {
      const cylinder =
        cylinders.find((part) => part.mountB === joints[action.at]) ??
        cylinders.find((part) => part.mountA === joints[action.at]);
      if (!cylinder) break;

      const reversedCylinder = cylinder.mountA === joints[action.at];
      if (reversedCylinder && build.id === 'crosshead') return { step, joints, reversedCylinder };

      const freeEnd = reversedCylinder ? cylinder.mountB : cylinder.mountA;
      if (!(freeEnd instanceof RealJoint)) break;
      joints = {
        ...joints,
        [action.to!]: freeEnd,
        drive: cylinder.seal,
      };
    } else if (action.action === 'point') {
      const center = joints[action.at]!;
      const tip = joints[action.to!]!;
      const points = realJoints(buildLink(links, center, tip)!).filter(
        (joint) => joint !== center && joint !== tip
      );
      const error = (pin: RealJoint) =>
        Math.hypot(pin.x + tip.x - 2 * center.x, pin.y + tip.y - 2 * center.y);
      const point = points.reduce<RealJoint | undefined>(
        (best, pin) => (!best || error(pin) < error(best) ? pin : best),
        undefined
      );
      joints = { ...joints, [action.point!]: point };
      // Allow a quarter of the half-length for hand placement.
      if (!point || error(point) > 0.25 * Math.hypot(tip.x - center.x, tip.y - center.y)) break;
    } else if (!satisfied(action, joints, links)) {
      break;
    }
    step++;
  }
  return { step, joints };
}

function linkMoves(links: readonly RealLink[], joints: Joints, step: BuildStep): Joints[] {
  const bound = new Set(Object.values(joints));
  const at = joints[step.at];
  return links.flatMap((link) => {
    const pins = realJoints(link);
    if (step.action === 'attach') {
      if (!at || !pins.includes(at)) return [];
      return pins.filter((pin) => !bound.has(pin)).map((pin) => ({ [step.to!]: pin }));
    }

    const fresh = pins.filter((pin) => !bound.has(pin));
    if (fresh.length !== 2) return [];
    // A freely drawn second link might have been drawn from either end.
    return [
      { [step.at]: fresh[0], [step.to!]: fresh[1] },
      { [step.at]: fresh[1], [step.to!]: fresh[0] },
    ];
  });
}

function satisfied(step: BuildStep, joints: Joints, links: readonly RealLink[]): boolean {
  const joint = joints[step.at];
  switch (step.action) {
    case 'ground':
      return !!joint?.ground;
    case 'input':
      return !!joint?.input;
    case 'weld':
      return !!joint?.isWelded;
    case 'slider':
      return (
        joint instanceof PrisJoint &&
        joint.rotates &&
        joint.ground &&
        Math.abs(Math.sin(joint.slotAngle)) < 0.01
      );
    case 'slot':
      return (
        joint instanceof PrisJoint &&
        joint.rotates &&
        joint.isSlotWellFormed &&
        joint.carrier === buildLink(links, joints['C'], joints['D'])
      );
    default:
      return false;
  }
}
