import { TUTORIAL_STEP_COUNT } from '../tutorial-steps';

export type BuildId = 'four-bar' | 'crosshead' | 'slider' | 'cylinder' | 'slot';
export type BuildAction =
  'bar' | 'attach' | 'weld' | 'point' | 'ground' | 'input' | 'slider' | 'cylinder' | 'slot';

export interface BuildStep {
  action: BuildAction;
  at: string;
  to?: string;
  point?: string;
  title: string;
  instruction: string;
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

export function buildCopy(copy: string, label: (role: string) => string, touch: boolean): string {
  return copy.replace(/\{(\w+)\}/g, (_, role: string) =>
    role === 'menu' ? (touch ? 'Press and hold' : 'Right-click') : label(role)
  );
}

const first: BuildStep = {
  action: 'bar',
  at: 'A',
  to: 'B',
  title: 'Draw the First Link',
  instruction:
    '{menu} on the empty grid and choose Add → Link. Place the second joint above the first.',
};

function attach(at: string, to: string, direction: string): BuildStep {
  return {
    action: 'attach',
    at,
    to,
    title: 'Attach a Link',
    instruction: `Open the menu on joint {${at}}, choose Attach → Link, and place the new joint ${direction}.`,
  };
}

function ground(at: string): BuildStep {
  return {
    action: 'ground',
    at,
    title: `Ground Joint {${at}}`,
    instruction: `Select joint {${at}} and turn on Grounded in Edit. This attaches it to the frame.`,
  };
}

function input(at: string): BuildStep {
  return {
    action: 'input',
    at,
    title: at === 'drive' ? 'Drive the Cylinder' : `Drive Joint {${at}}`,
    instruction: `Select joint {${at}} in Edit and press Add Input.`,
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
    stepCount: steps.length + 1,
    thumbnail: `assets/tutorial/${id}.png`,
  };
}

export const BUILDS = {
  crosshead: build(
    'crosshead',
    'Build a Hydraulic Crosshead',
    'Weld a press head to a cylinder rod and move it along a fixed frame.',
    { A: [1.8, 1], B: [1.8, 2.2], C: [1.8, -0.2], D: [-2.2, 1], F: [-2.2, -0.33] },
    [
      { ...first, title: 'Draw Half of the Press Head' },
      {
        action: 'point',
        at: 'A',
        to: 'B',
        point: 'C',
        title: 'Finish the Press Head',
        instruction:
          'Open the menu on link {AB} and choose Attach → Tracer Point. Drag the new point along the link’s line and past joint {A}. Place it as far from {A} as joint {B} is, so {A} is halfway between the ends.',
      },
      {
        action: 'cylinder',
        at: 'A',
        to: 'D',
        title: 'Attach the Cylinder Rod',
        instruction:
          'Open the menu on joint {A} and choose Attach → Cylinder. Place the barrel several joint widths away on open grid, roughly at a right angle to the press head.',
      },
      {
        action: 'weld',
        at: 'A',
        title: 'Weld the Press Head to the Rod',
        instruction:
          'Select joint {A} and set Joint Type to Welded. The press head stays square to the rod throughout the stroke.',
      },
      attach(
        'D',
        'F',
        'a few joint widths away from the barrel’s end joint, roughly parallel to the press head'
      ),
      {
        action: 'weld',
        at: 'D',
        title: 'Weld the Barrel to Its Frame',
        instruction:
          'Select joint {D} and set Joint Type to Welded. The barrel and link {DF} now share one orientation.',
      },
      ground('D'),
      ground('F'),
      input('drive'),
    ]
  ),
  slider: build(
    'slider',
    'Build a Slider-Crank',
    'Connect a crank to a pin that travels along a straight slot.',
    { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    [
      first,
      attach('B', 'C', 'well to the right, level with joint {A}'),
      ground('A'),
      ground('C'),
      {
        action: 'slider',
        at: 'C',
        title: 'Give Joint {C} a Horizontal Slot',
        instruction:
          'Select joint {C}, set Joint Type to Pin-in-slot, and keep Slider Angle at zero. The slot stays grounded while link {BC} pivots.',
      },
      input('A'),
    ]
  ),
  cylinder: build(
    'cylinder',
    'Build a Cylinder-Driven Rocker',
    'Open and close a cylinder to swing a rocker.',
    { A: [-2, 0], B: [-1, 2], C: [2, 0] },
    [
      first,
      {
        action: 'cylinder',
        at: 'B',
        to: 'C',
        title: 'Attach the Cylinder to Joint {B}',
        instruction:
          'Open the menu on joint {B} and choose Attach → Cylinder. Place the barrel several joint widths away on open grid, roughly at a right angle to the rocker.',
      },
      ground('A'),
      ground('C'),
      input('drive'),
    ]
  ),
  slot: build(
    'slot',
    'Build a Pin-in-Slot Rocker',
    'Slide a crank pin along a pivoted link to rock it back and forth.',
    { A: [-2, 0], B: [-2, 1], C: [2, 0], D: [-3, 1.9] },
    [
      first,
      {
        action: 'bar',
        at: 'C',
        to: 'D',
        title: 'Draw the Slotted Link',
        instruction:
          '{menu} on empty grid to the right of joint {A} and choose Add → Link. Draw toward the upper left, passing close to joint {B}. Leave both ends separate from the crank.',
      },
      {
        action: 'slot',
        at: 'B',
        title: 'Cut a Slot for Joint {B}',
        instruction:
          'Drag joint {B} onto the middle of link {CD} and release when the slot preview appears. The joint can now slide while the crank rotates.',
      },
      ground('A'),
      ground('C'),
      input('A'),
    ]
  ),
};

export const BUILD_ORDER: readonly TutorialCatalogCard[] = [
  {
    id: 'four-bar',
    title: 'Build a Four-Bar',
    description: 'Turn a crank to swing a rocker between two fixed pivots.',
    thumbnail: 'assets/tutorial/four-bar.png',
    stepCount: TUTORIAL_STEP_COUNT,
  },
  ...Object.values(BUILDS),
];
