import { GUIDED_INPUT_SPEEDS } from '../tutorial-hints';
import { TUTORIAL_STEP_COUNT } from '../tutorial-steps';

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
  inputSpeeds?: readonly [number, number];
}

export interface TutorialCatalogCard {
  id: BuildId;
  title: string;
  description: string;
  thumbnail: string;
  stepCount: number;
}

export interface TutorialBuild extends TutorialCatalogCard {
  points: Record<string, readonly [number, number]>;
  steps: readonly BuildStep[];
}

export function buildCopy(copy: string, label: (role: string) => string): string {
  return copy.replace(/\{(\w+)\}/g, (_, role: string) => label(role));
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
    instruction: `Attach a link at joint {${at}}, extending ${direction}.`,
  };
}

function ground(at: string, groundTogether: string, horizontalSlot?: string): BuildStep {
  return {
    action: 'ground',
    at,
    groundTogether,
    horizontalSlot,
    title: 'Ground Joints',
    instruction: horizontalSlot
      ? `Ground joints {${at}} and {${groundTogether}}, then set Slider Angle to 0° at joint {${horizontalSlot}}.`
      : `Ground joints {${at}} and {${groundTogether}}.`,
    hints: horizontalSlot
      ? ['Slider Angle becomes available after you ground the slot.']
      : undefined,
  };
}

function input(
  at: string,
  inputSpeeds: readonly [number, number] = GUIDED_INPUT_SPEEDS
): BuildStep {
  return {
    action: 'input',
    at,
    title: 'Add Input',
    instruction: `Add input to joint {${at}} and set Input Speed to ${inputSpeeds[0]}.`,
    inputSpeeds,
  };
}

function build(
  id: Exclude<BuildId, 'four-bar'>,
  title: string,
  description: string,
  points: TutorialBuild['points'],
  steps: readonly BuildStep[]
): TutorialBuild {
  return {
    id,
    title,
    description,
    points,
    steps,
    stepCount: steps.length,
    thumbnail: `assets/tutorial/${id}.png`,
  };
}

export const BUILDS = {
  crosshead: build(
    'crosshead',
    'Build a Small Press',
    'Use a cylinder to move a straight link back and forth.',
    { A: [1.8, -0.2], B: [1.8, 2.2], C: [1.8, 1], D: [-2.2, 1], F: [-2.2, -0.33] },
    [
      { ...first, title: 'Add the Moving Link' },
      {
        action: 'cylinder',
        at: 'C',
        to: 'D',
        fromBar: true,
        title: 'Attach the Cylinder to the Middle',
        instruction: 'Attach a cylinder to the middle of link {AB} from the left side.',
        hints: cylinderHints,
      },
      {
        action: 'weld',
        at: 'C',
        title: 'Join the Link and Cylinder',
        instruction: 'Set Joint Type to Welded for joint {C}.',
        hints: ['A welded joint holds the parts at the same angle so they move together.'],
      },
      attach('D', 'F', 'a short distance down'),
      {
        action: 'weld',
        at: 'D',
        title: 'Join the Cylinder to Its Support',
        instruction: 'Set Joint Type to Welded for joint {D}.',
      },
      ground('D', 'F'),
      input('drive', [1, 1.25]),
    ]
  ),
  slider: build(
    'slider',
    'Build a Sliding Link',
    'Turn one link to make the end of another slide in a straight line.',
    { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    [
      first,
      attach('B', 'C', 'well to the right, level with joint {A}'),
      {
        action: 'slider',
        at: 'C',
        title: 'Set Joint {C} to Pin-in-slot',
        instruction: 'Set Joint Type to Pin-in-slot for joint {C}.',
        hints: ['The slot gives the joint a straight path while the attached link can still turn.'],
      },
      ground('A', 'C', 'C'),
      input('A'),
    ]
  ),
  cylinder: build(
    'cylinder',
    'Build a Cylinder-Powered Link',
    'Open and close a cylinder to swing a link back and forth.',
    { A: [-2, 0], B: [-1, 2], C: [2, 0] },
    [
      first,
      {
        action: 'cylinder',
        at: 'B',
        to: 'C',
        title: 'Attach the Cylinder to Joint {B}',
        instruction: 'Attach a cylinder to joint {B}, extending down and to the right.',
        hints: cylinderHints,
      },
      ground('A', 'C'),
      input('drive', [1, 1.25]),
    ]
  ),
  slot: build(
    'slot',
    'Build a Link with a Slot',
    'Slide a joint along a second link to swing it back and forth.',
    // Leave room at both slot ends for the entire sweep of the turning link.
    { A: [-1.5, 0], B: [-1.5, 1], C: [1.5, 0], D: [-3.3, 1.6] },
    [
      first,
      {
        action: 'bar',
        at: 'C',
        to: 'D',
        title: 'Add a Separate Link',
        instruction: 'Add a separate link that passes near joint {B}.',
      },
      {
        action: 'slot',
        at: 'B',
        title: 'Place Joint {B} in a Slot',
        instruction: 'Place joint {B} in a slot on link {CD}.',
        hints: ['Drop between the two end joints to give the joint room to slide.'],
      },
      ground('A', 'C'),
      input('A', [15, 20]),
    ]
  ),
  saw: build(
    'saw',
    'Build a Reciprocating Saw',
    'Turn a short link to move a saw blade back and forth in a straight line.',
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
        instruction: 'Add a separate upright link just to the right of joint {B}.',
        hints: [
          'Leave at least the length of the short link above and below joint {B} so the joint has room to slide.',
        ],
      },
      {
        action: 'slot',
        at: 'B',
        title: 'Place Joint {B} in a Slot',
        instruction: 'Place joint {B} in a slot on link {CD}.',
      },
      {
        ...attach('C', 'E', 'to the right, level with joint {C}'),
        title: 'Attach the Saw Blade',
        instruction: 'Attach a horizontal link to the right of joint {C}.',
      },
      {
        action: 'prismatic',
        at: 'C',
        title: 'Set the Saw Blade Joint to Prismatic',
        instruction: 'Set Joint Type to Prismatic for joint {C}.',
        hints: ['A prismatic joint lets the two links slide together without turning.'],
      },
      ground('A', 'C', 'C'),
      input('A'),
    ]
  ),
};

export const BUILD_ORDER: readonly TutorialCatalogCard[] = [
  {
    id: 'four-bar',
    title: 'Build a Four-Bar',
    description: 'Join three links and turn one to see how the others move.',
    thumbnail: 'assets/tutorial/four-bar.png',
    stepCount: TUTORIAL_STEP_COUNT,
  },
  ...Object.values(BUILDS),
];
