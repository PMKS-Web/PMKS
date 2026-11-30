export type BuildId = 'four-bar' | 'crosshead' | 'slider' | 'cylinder' | 'slot';
export type BuildAction =
  | 'bar'
  | 'attach'
  | 'connect'
  | 'weld'
  | 'point'
  | 'ground'
  | 'input'
  | 'slider'
  | 'cylinder'
  | 'slot'
  | 'load';
export interface BuildStep {
  action: BuildAction;
  at: string;
  to?: string;
  point?: string;
  title: string;
  instruction: string;
}
export function achievedBuildStep(step: BuildStep): string {
  const pair = step.at + (step.to ?? '');
  switch (step.action) {
    case 'attach':
    case 'connect':
      return 'Link ' + pair + ' attached';
    case 'bar':
      return 'Link ' + pair + ' drawn';
    case 'ground':
      return 'Joint ' + step.at + ' grounded';
    case 'input':
      return step.at === 'seal' ? 'Cylinder input set' : 'Joint ' + step.at + ' is the input';
    case 'slider':
      return 'Slider guide set';
    case 'point':
      return 'Platen ends placed';
    case 'weld':
      return 'Joint ' + step.at + ' welded';
    case 'cylinder':
      return 'Cylinder rod attached';
    case 'slot':
      return 'Pin riding in the slot';
    case 'load':
      return 'Load applied';
  }
}

export interface TutorialBuild {
  id: BuildId;
  title: string;
  description: string;
  points: Record<string, readonly [number, number]>;
  steps: readonly BuildStep[];
}
const first: BuildStep = {
  action: 'bar',
  at: 'A',
  to: 'B',
  title: 'Draw the first link',
  instruction:
    'Right-click or press and hold the empty grid. Choose Add → Link and place the other end above the first. The pins are A and B.',
};
function attach(at: string, to: string, direction: string): BuildStep {
  return {
    action: 'attach',
    at,
    to,
    title: 'Attach link ' + at + to,
    instruction:
      'Open the menu on joint ' +
      at +
      ', choose Attach → Link, and place ' +
      to +
      ' ' +
      direction +
      '.',
  };
}
function ground(at: string): BuildStep {
  return {
    action: 'ground',
    at,
    title: 'Ground joint ' + at,
    instruction:
      'Select joint ' + at + ' and turn on Grounded in Edit. This attaches it to the frame.',
  };
}
function input(at: string): BuildStep {
  return {
    action: 'input',
    at,
    title: 'Drive joint ' + at,
    instruction:
      'Open the menu on ' + at + ' and turn on Driven Input. Use Play to inspect the motion.',
  };
}
const fourPoints = { A: [-2, 0], B: [-2, 1], C: [1, 2.8], D: [2, 0] } as const;
export const BUILDS: Record<BuildId, TutorialBuild> = {
  'four-bar': {
    id: 'four-bar',
    title: 'Build a four-bar',
    description: 'Turn a crank to swing a rocker between two fixed pivots.',
    points: fourPoints,
    steps: [
      first,
      attach('B', 'C', 'above and to the right'),
      attach('C', 'D', 'below and to the right'),
      ground('A'),
      ground('D'),
      input('A'),
    ],
  },
  crosshead: {
    id: 'crosshead',
    title: 'Build a hydraulic crosshead',
    description: 'Weld a press head to a cylinder rod and drive it along a fixed frame.',
    points: { A: [1.8, 1], B: [1.8, 2.2], C: [1.8, -0.2], D: [-2.2, 1], F: [-2.2, -0.33] },
    steps: [
      {
        ...first,
        title: 'Draw the upper half of the press head',
        instruction:
          'Open the empty grid menu, choose Add Link and place B directly above A. A will be the center of the press head.',
      },
      {
        action: 'point',
        at: 'A',
        to: 'B',
        point: 'C',
        title: 'Extend the press head below A',
        instruction:
          'Open the menu on AB and add a Tracer Point. Drag C below A, the same distance as B is above it. B, A and C form one rigid platen.',
      },
      {
        action: 'cylinder',
        at: 'A',
        to: 'D',
        title: 'Pin the cylinder rod to the platen',
        instruction:
          'Open the empty grid menu to the left of A, about three platen half-lengths away. Choose Cylinder and place the rod end on A. D is the barrel mount.',
      },
      {
        action: 'weld',
        at: 'A',
        title: 'Weld the platen to the rod',
        instruction:
          'Select A and change Joint Type to Welded. The platen now stays square to the rod throughout the stroke.',
      },
      attach('D', 'F', 'directly below the barrel mount'),
      {
        action: 'weld',
        at: 'D',
        title: 'Weld the barrel to its frame',
        instruction:
          'Select D and change Joint Type to Welded. The barrel and frame leg DF now share one orientation.',
      },
      ground('D'),
      ground('F'),
      {
        action: 'input',
        at: 'seal',
        title: 'Drive the seal',
        instruction:
          'Select the slider mark on the cylinder head and add an input. The barrel stays on the frame while the rod carries the platen.',
      },
    ],
  },
  slider: {
    id: 'slider',
    title: 'Build a slider-crank',
    description: 'Connect a rotary crank to a pin that travels along a straight guide.',
    points: { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    steps: [
      first,
      attach('B', 'C', 'well to the right, level with A'),
      ground('A'),
      ground('C'),
      {
        action: 'slider',
        at: 'C',
        title: 'Give C a horizontal guide',
        instruction:
          'Select C, set Joint Type to Pin-in-slot and keep Slider Angle at zero. Its guide stays grounded while the connecting rod pivots.',
      },
      input('A'),
    ],
  },
  cylinder: {
    id: 'cylinder',
    title: 'Build a cylinder-driven rocker',
    description: 'Pin a cylinder to a rocker and use its stroke to swing the arm.',
    points: { A: [-2, 0], B: [-1, 2], C: [2, 0] },
    steps: [
      first,
      {
        action: 'cylinder',
        at: 'B',
        title: 'Pin the rod end to B',
        instruction:
          'Open the grid menu well to the right of A and choose Add → Cylinder. Place the far end on B so the rod and rocker share a pin. The free barrel mount is C.',
      },
      ground('A'),
      ground('C'),
      {
        action: 'input',
        at: 'seal',
        title: 'Drive the cylinder stroke',
        instruction:
          'Select the cream slider mark on the cylinder head and add an input. Play to see the rod extend and retract as the arm swings.',
      },
    ],
  },
  slot: {
    id: 'slot',
    title: 'Build a pin-in-slot rocker',
    description: 'Slide a crank pin along a pivoted bar to rock the bar back and forth.',
    points: { A: [-2, 0], B: [-2, 1], C: [2, 0], D: [-3, 1.9] },
    steps: [
      first,
      {
        action: 'bar',
        at: 'C',
        to: 'D',
        title: 'Draw the slotted arm',
        instruction:
          'From empty grid to the right of A, use Add → Link. Draw CD toward the upper left, passing close to B. Leave its ends separate from the crank.',
      },
      {
        action: 'slot',
        at: 'B',
        title: 'Cut a slot for B',
        instruction:
          'Drag pin B onto the middle of CD and release when the slot preview appears. B can now slide along CD while the crank rotates.',
      },
      ground('A'),
      ground('C'),
      input('A'),
    ],
  },
};
export const BUILD_ORDER = Object.values(BUILDS);
export const LOAD_STEP: BuildStep = {
  action: 'load',
  at: 'B',
  to: 'C',
  title: 'Apply a load to the rod',
  instruction: 'Select link BC. In Edit, use Add Force to place a force at its center of mass.',
};
