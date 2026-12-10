import {
  GUIDED_INPUT_SPEED,
  buildActionDirections,
  type TutorialChrome,
  type TutorialHint,
} from '../tutorial-hints';
import {
  TUTORIAL_STEP_COUNT,
  groundTask,
  speedTask,
  type TutorialCopy,
  type TutorialTask,
} from '../tutorial-steps';
import type { RealJoint } from '../joint';

export type BuildId = 'four-bar' | 'crosshead' | 'slider' | 'cylinder' | 'slot' | 'saw';
export type BuildAction =
  'bar' | 'attach' | 'weld' | 'ground' | 'input' | 'slider' | 'prismatic' | 'cylinder' | 'slot';

export const BUILD_CONTROLS: Record<BuildAction, { label: string; icon: string }> = {
  bar: { label: 'Add → Link', icon: 'new_link' },
  attach: { label: 'Attach → Link', icon: 'new_link' },
  weld: { label: 'Welded', icon: 'joint_welded' },
  ground: { label: 'Grounded', icon: 'add_ground' },
  input: { label: 'Driven Input', icon: 'add_input' },
  slider: { label: 'Pin-in-slot', icon: 'joint_pin_in_slot' },
  prismatic: { label: 'Prismatic', icon: 'joint_prismatic' },
  cylinder: { label: 'Attach → Cylinder', icon: 'add_cylinder' },
  slot: { label: 'Pin-in-slot', icon: 'joint_pin_in_slot' },
};

export interface BuildStep {
  action: BuildAction;
  at: string;
  to?: string;
  fromBar?: boolean;
  title: string;
  instruction: string;
  hints?: readonly string[];
  groundTogether?: string;
  horizontalSlot?: string;
  inputSpeed?: number;
}

export interface TutorialCatalogCard {
  id: BuildId;
  title: string;
  description: string;
  thumbnail: string;
  animation: string;
  stepCount: number;
  estimatedMinutes: number;
}

export interface TutorialBuild extends TutorialCatalogCard {
  points: Record<string, readonly [number, number]>;
  steps: readonly BuildStep[];
}

export function buildCopy(copy: string, label: (role: string) => string): string {
  return copy.replace(/\{(\w+)\}/g, (_, role: string) => label(role));
}

export function buildTasksFor(
  step: BuildStep,
  chrome: TutorialChrome,
  label: (role: string) => string,
  joints: Readonly<Record<string, RealJoint | undefined>>,
  speedUnit: string,
  speedValue = step.inputSpeed
): TutorialTask[] {
  if (step.action === 'ground' && step.groundTogether) {
    const tasks = [step.at, step.groundTogether].map((role) =>
      groundTask(chrome, `Joint ${label(role)}`, joints[role])
    );
    return tasks;
  }

  const control = BUILD_CONTROLS[step.action];
  const task: TutorialTask = {
    kind: step.action === 'input' ? 'input' : 'action',
    text: buildCopy(step.instruction, label),
    directions: buildActionDirections(step, chrome, control.label, control.icon),
  };
  if (step.action !== 'input' || speedValue === undefined) return [task];
  return [task, speedTask(speedValue, speedUnit)];
}

export function buildStepCopy(
  original: BuildStep,
  chrome: TutorialChrome,
  label: (role: string) => string,
  joints: Readonly<Record<string, RealJoint | undefined>>,
  existingSlotNeedsType: boolean
): TutorialCopy {
  const step: BuildStep = existingSlotNeedsType
    ? {
        ...original,
        action: 'slider',
        title: 'Set Joint Type to Pin-in-slot',
        instruction: `Set Joint Type to Pin-in-slot for Joint {${original.at}}.`,
      }
    : original;
  const hints: TutorialHint[] = (step.hints ?? []).map((hint) => ({
    text: buildCopy(hint, label),
  }));
  if (step.groundTogether && !chrome.touch && chrome.multiSelect) {
    hints.push({
      text: `To fix both joints at once, select Joint ${label(step.at)}, use ${chrome.multiSelect} on Joint ${label(step.groundTogether)}, then turn on Grounded.`,
      svgIcon: 'add_ground',
      iconLabel: 'Grounded',
    });
  }
  const speed = chrome.inputSpeed;
  return {
    title: buildCopy(step.title, label),
    tasks: buildTasksFor(step, chrome, label, joints, speed?.unit ?? 'RPM', speed?.value),
    hints,
  };
}

const first: BuildStep = {
  action: 'bar',
  at: 'A',
  to: 'B',
  title: 'Add Your First Link',
  instruction: 'Add a link pointing up.',
};

const cylinderHints = [
  'Adding a cylinder on the grid places the barrel where you start.',
  'Attaching a cylinder to a joint or link connects the rod there.',
];

function attach(at: string, to: string, direction: string): BuildStep {
  return {
    action: 'attach',
    at,
    to,
    title: 'Attach a Link',
    instruction: `Attach a link at Joint {${at}}, extending ${direction}.`,
  };
}

function ground(at: string, groundTogether: string, horizontalSlot?: string): BuildStep {
  return {
    action: 'ground',
    at,
    groundTogether,
    horizontalSlot,
    title: 'Ground Joints',
    instruction: `Ground Joint {${at}} and Joint {${groundTogether}}.`,
  };
}

function input(at: string, inputSpeed = GUIDED_INPUT_SPEED): BuildStep {
  return {
    action: 'input',
    at,
    title: 'Add Input',
    instruction: `Turn on Driven Input for Joint {${at}}.`,
    inputSpeed,
  };
}

function build(
  id: Exclude<BuildId, 'four-bar'>,
  title: string,
  description: string,
  points: TutorialBuild['points'],
  steps: readonly BuildStep[],
  estimatedMinutes: number
): TutorialBuild {
  return {
    id,
    title,
    description,
    points,
    steps,
    stepCount: steps.length,
    estimatedMinutes,
    thumbnail: `assets/tutorial/${id}.png`,
    animation: `assets/tutorial/${id}.webp`,
  };
}

export const BUILDS = {
  crosshead: build(
    'crosshead',
    'Small Press',
    'A cylinder moves a link in a straight line.',
    { A: [1.8, -0.2], B: [1.8, 2.2], C: [1.8, 1], D: [-2.2, 1], F: [-2.2, -0.33] },
    [
      { ...first, title: 'Add the Moving Link' },
      {
        action: 'cylinder',
        at: 'C',
        to: 'D',
        fromBar: true,
        title: 'Attach the Cylinder to the Middle',
        instruction: 'Attach a cylinder to the middle of Link {AB} from the left side.',
        hints: cylinderHints,
      },
      {
        action: 'weld',
        at: 'C',
        title: 'Join the Link and Cylinder',
        instruction: 'Set Joint Type to Welded for Joint {C}.',
        hints: ['A welded joint holds the parts at the same angle so they move together.'],
      },
      attach('D', 'F', 'a short distance down'),
      {
        action: 'weld',
        at: 'D',
        title: 'Join the Cylinder to Its Support',
        instruction: 'Set Joint Type to Welded for Joint {D}.',
      },
      ground('D', 'F'),
      input('drive', 1),
    ],
    5
  ),
  slider: build(
    'slider',
    'Sliding Link',
    'A turning link drives a straight slide.',
    { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    [
      first,
      attach('B', 'C', 'well to the right, level with Joint {A}'),
      {
        action: 'slider',
        at: 'C',
        title: 'Let Joint {C} Slide and Turn',
        instruction: 'Set Joint Type to Pin-in-slot for Joint {C}.',
        hints: ['The slot gives the joint a straight path while the attached link can still turn.'],
      },
      ground('A', 'C', 'C'),
      input('A'),
    ],
    4
  ),
  cylinder: build(
    'cylinder',
    'Cylinder-Powered Link',
    'A cylinder swings a link back and forth.',
    { A: [-2, 0], B: [-1, 2], C: [2, 0] },
    [
      first,
      {
        action: 'cylinder',
        at: 'B',
        to: 'C',
        title: 'Attach the Cylinder to Joint {B}',
        instruction: 'Attach a cylinder to Joint {B}, extending down and to the right.',
        hints: cylinderHints,
      },
      ground('A', 'C'),
      input('drive', 1),
    ],
    3
  ),
  slot: build(
    'slot',
    'Link with a Slot',
    'A sliding joint makes a link swing.',
    // Leave room at both slot ends for the entire sweep of the turning link.
    { A: [-1.5, 0], B: [-1.5, 1], C: [1.5, 0.42], D: [-3.3, 2.02] },
    [
      first,
      {
        action: 'bar',
        at: 'C',
        to: 'D',
        title: 'Add a Separate Link',
        instruction: 'Add a separate link near Joint {B}, leaving a gap between the links.',
      },
      {
        action: 'slot',
        at: 'B',
        title: 'Place Joint {B} in a Slot',
        instruction: 'Drag Joint {B} onto Link {CD}, between its end joints.',
        hints: ['Drop between the two end joints to give the joint room to slide.'],
      },
      ground('A', 'C'),
      input('A', 15),
    ],
    4
  ),
  saw: build(
    'saw',
    'Reciprocating Saw',
    'A turning link drives a back-and-forth stroke.',
    { A: [-2.4, 0], B: [-1.15, 0], C: [-0.9, -2.3], D: [-0.9, 2.3], E: [3.5, -2.3] },
    [
      {
        ...first,
        title: 'Add the Turning Link',
        instruction: 'Add a short link pointing right.',
      },
      {
        action: 'bar',
        at: 'C',
        to: 'D',
        title: 'Add the Upright Link',
        instruction: 'Add a separate upright link just to the right of Joint {B}.',
        hints: [
          'Leave at least the length of the short link above and below Joint {B} so the joint has room to slide.',
        ],
      },
      {
        action: 'slot',
        at: 'B',
        title: 'Place Joint {B} in a Slot',
        instruction: 'Drag Joint {B} onto Link {CD}, between its end joints.',
      },
      {
        ...attach('C', 'E', 'to the right, level with Joint {C}'),
        title: 'Attach Link {CE}',
        instruction: 'Start at Joint {C} and place the other end to the right at the same height.',
      },
      {
        action: 'prismatic',
        at: 'C',
        title: 'Change How Joint {C} Moves',
        instruction: 'Set Joint Type to Prismatic for Joint {C} on Link {CE}.',
        hints: ['A prismatic joint lets the two links slide together without turning.'],
      },
      ground('A', 'C', 'C'),
      input('A'),
    ],
    6
  ),
};

export const BUILD_ORDER: readonly TutorialCatalogCard[] = [
  {
    id: 'four-bar',
    title: 'Four-Bar',
    description: 'One turning link moves the rest.',
    thumbnail: 'assets/tutorial/four-bar.png',
    animation: 'assets/tutorial/four-bar.webp',
    stepCount: TUTORIAL_STEP_COUNT,
    estimatedMinutes: 3,
  },
  ...Object.values(BUILDS),
];
