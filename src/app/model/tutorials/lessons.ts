import type { Lesson, LessonId, TaskControl, TaskSpec } from './lesson';

/**
 * The nine lessons, in catalog order.
 *
 * Every step teaches the Edit panel's way of doing it; the first lesson says
 * once that the right-click menu has the same controls. Each lesson after the
 * Four-Bar adds one idea and closes on the same Make It Run step, so ground,
 * input and Play become a habit rather than a lesson of their own.
 */

const control = {
  link: { icon: 'new_link', label: 'Link' },
  ground: { icon: 'add_ground', label: 'Grounded' },
  input: { icon: 'add_input', label: 'Driven Input' },
  pinInSlot: { icon: 'joint_pin_in_slot', label: 'Pin-in-slot' },
  prismatic: { icon: 'joint_prismatic', label: 'Prismatic' },
  welded: { icon: 'joint_welded', label: 'Welded' },
  placeInSlot: { icon: 'joint_pin_in_slot', label: 'Place in Slot' },
  cylinder: { icon: 'add_cylinder', label: 'Cylinder' },
  tracer: { icon: 'add_tracer', label: 'Tracer' },
  force: { icon: 'add_force', label: 'Force' },
  reaction: { icon: 'vector_force', label: 'Force' },
  play: { icon: 'play_arrow', label: 'Play', font: true },
  undo: { icon: 'undo', label: 'Undo', font: true },
  kinematic: { icon: 'query_stats', label: 'Kinematic Analysis', font: true },
  forceMode: { icon: 'balance', label: 'Force Analysis', font: true },
} satisfies Record<string, TaskControl>;

const play: TaskSpec = {
  kind: 'event',
  event: 'play',
  say: 'Press Play.',
  control: control.play,
};

function ground(at: string): TaskSpec {
  return {
    kind: 'ground',
    at,
    say: `Turn on Grounded for Joint {${at}}.`,
    control: control.ground,
  };
}

function input(at: string, what = `Joint {${at}}`): TaskSpec {
  return { kind: 'input', at, say: `Turn on Driven Input for ${what}.`, control: control.input };
}

/** The closing step every build after the first shares. */
function makeItRun(
  grounds: readonly string[],
  drive: string,
  why: string,
  driveName?: string
): Lesson['steps'][number] {
  return {
    title: 'Make It Run',
    why,
    tasks: [...grounds.map(ground), input(drive, driveName), play],
  };
}

const FOUR_BAR_POINTS = { A: [-2, 0], B: [-2, 1], C: [0.99, 2.82], D: [2, 0] } as const;

export const LESSONS: readonly Lesson[] = [
  {
    id: 'four-bar',
    title: 'Four-Bar',
    section: 'builds',
    badge: 'Start Here',
    blurb: 'Build, run and change a linkage, then read its motion.',
    minutes: 4,
    points: FOUR_BAR_POINTS,
    shape: [
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'D'],
    ],
    steps: [
      {
        title: 'Add a Link',
        why: 'Every mechanism is links joined at joints.',
        tip: 'Everything in the Edit panel is also in the right-click menu.',
        tasks: [
          {
            kind: 'add-link',
            at: 'A',
            to: 'B',
            say: 'In the Edit panel, choose Link under Add, then click two points on the grid.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Build a Chain',
        why: 'A new link starting at a joint is pinned to it.',
        tasks: [
          {
            kind: 'attach-link',
            at: 'B',
            to: 'C',
            say: 'Select Joint {B}, choose Link under Attach, then click where the end goes.',
            control: control.link,
          },
          {
            kind: 'attach-link',
            at: 'C',
            to: 'D',
            say: 'Attach a third link at Joint {C}.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Ground the Ends',
        why: 'Grounded joints are pinned to the frame, so the chain can only swing.',
        tip: 'Selecting a part opens its properties. Use {multiSelect} to select both ends at once.',
        tasks: [ground('A'), ground('D')],
      },
      {
        title: 'Add Input and Play',
        why: 'The input is the joint a motor turns. One input moves the whole linkage.',
        tip: 'Input Speed, under Driven Input in the Edit panel, sets how fast it turns.',
        tasks: [input('A'), play],
      },
      {
        title: 'Change the Design',
        why: 'You can reshape a mechanism at any time, and Undo puts it back.',
        tip: 'Dragging a moving part pauses it at that pose.',
        tasks: [
          { kind: 'event', event: 'drag', say: 'Drag Joint {C} to a new place.' },
          {
            kind: 'event',
            event: 'undo',
            say: 'Choose Undo to put it back.',
            control: control.undo,
          },
        ],
      },
      {
        title: 'See the Motion',
        why: 'Kinematic Analysis graphs where every part goes through one cycle.',
        tasks: [
          {
            kind: 'mode',
            tab: 'kinematic',
            say: 'Open Kinematic Analysis.',
            control: control.kinematic,
          },
          {
            kind: 'select',
            at: 'B',
            graph: 'position',
            say: 'Select Joint {B} and read its Position graph.',
          },
        ],
      },
    ],
    learned: [
      'Add and attach links',
      'Ground joints and add an input',
      'Play, drag and undo',
      'Read a Position graph',
    ],
  },
  {
    id: 'slider-crank',
    title: 'Slider-Crank',
    section: 'builds',
    blurb: 'A turning crank pushes a joint along a straight slot.',
    minutes: 3,
    points: { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    shape: [
      ['A', 'B'],
      ['B', 'C'],
    ],
    mustMove: ['B'],
    steps: [
      {
        title: 'Add the Crank',
        why: 'The crank is the short link the motor turns.',
        tasks: [
          {
            kind: 'add-link',
            at: 'A',
            to: 'B',
            say: 'Add a short link pointing up.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Attach the Rod',
        why: 'The rod carries the crank’s turn out to the slider.',
        tasks: [
          {
            kind: 'attach-link',
            at: 'B',
            to: 'C',
            level: true,
            say: 'Attach a long link at Joint {B}, ending level with Joint {A}.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Let Joint C Slide',
        why: 'A Pin-in-slot joint moves along a straight line and still turns.',
        tasks: [
          {
            kind: 'joint-type',
            at: 'C',
            type: 'pin-in-slot',
            say: 'Select Joint {C} and set Joint Type to Pin-in-slot.',
            control: control.pinInSlot,
          },
        ],
      },
      makeItRun(['A', 'C'], 'A', 'Grounding a sliding joint fixes its slot to the frame.'),
    ],
    learned: ['Pin-in-slot joints', 'Grounding a slot'],
  },
  {
    id: 'slotted-lever',
    title: 'Slotted Lever',
    section: 'builds',
    blurb: 'A crank pin rides a slot in a lever and rocks it.',
    minutes: 3,
    // Room at both slot ends for the whole sweep of the crank pin.
    points: { A: [-1.5, 0], B: [-1.5, 1], C: [1.5, 0.42], D: [-3.3, 2.02] },
    shape: [
      ['A', 'B'],
      ['C', 'D'],
    ],
    mustMove: ['B'],
    steps: [
      {
        title: 'Add the Crank',
        why: 'The crank pin will ride along the lever.',
        tasks: [
          {
            kind: 'add-link',
            at: 'A',
            to: 'B',
            say: 'Add a short link pointing up.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Add the Lever',
        why: 'A separate link can carry a slot for another joint.',
        tasks: [
          {
            kind: 'add-link',
            at: 'C',
            to: 'D',
            say: 'Add a separate long link passing near Joint {B}.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Place B in a Slot',
        why: 'Place in Slot cuts a slot in a link for the selected joint.',
        tasks: [
          {
            kind: 'place-in-slot',
            at: 'B',
            on: ['C', 'D'],
            say: 'Select Joint {B}, choose Place in Slot under Actions, then click Link {CD}.',
            control: control.placeInSlot,
          },
        ],
      },
      makeItRun(['A', 'C'], 'A', 'The lever turns about Joint C while the pin slides in it.'),
    ],
    learned: ['Place in Slot', 'Slots in moving links'],
  },
  {
    id: 'scotch-yoke',
    title: 'Scotch Yoke',
    section: 'builds',
    blurb: 'A crank in a slotted yoke makes straight back-and-forth motion.',
    minutes: 2,
    start: 'scotch-yoke',
    points: { A: [-2.4, 0], B: [-1.15, 0], C: [-1.15, -2.3], D: [-1.15, 2.3], E: [3.5, -2.3] },
    shape: [
      ['A', 'B'],
      ['C', 'D'],
      ['C', 'E'],
    ],
    mustMove: ['B', 'D'],
    steps: [
      {
        title: 'Attach the Guide',
        why: 'The crank and the slotted yoke are built. The guide sets the yoke’s direction.',
        tasks: [
          {
            kind: 'attach-link',
            at: 'C',
            to: 'E',
            level: true,
            say: 'Attach a link at Joint {C}, ending to the right at the same height.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Slide Without Turning',
        why: 'A Prismatic joint slides along its link and cannot turn.',
        tasks: [
          {
            kind: 'joint-type',
            at: 'C',
            type: 'prismatic',
            say: 'Select Joint {C} and set Joint Type to Prismatic.',
            control: control.prismatic,
          },
        ],
      },
      makeItRun(['A', 'C'], 'A', 'Grounding Joint C fixes the guide, so the yoke slides along it.'),
    ],
    learned: ['Prismatic joints', 'Starting from a partly built drawing'],
  },
  {
    id: 'cylinder-link',
    title: 'Cylinder-Powered Link',
    section: 'builds',
    blurb: 'A hydraulic cylinder swings a link back and forth.',
    minutes: 2,
    start: 'cylinder-link',
    ground: ['A'],
    points: { A: [-2, 0], B: [-1, 2], C: [2, 0] },
    shape: [
      ['A', 'B'],
      ['B', 'C'],
    ],
    mustMove: ['B'],
    steps: [
      {
        title: 'Attach a Cylinder',
        why: 'A cylinder pushes and pulls along a straight line.',
        tasks: [
          {
            kind: 'attach-cylinder',
            at: 'B',
            to: 'C',
            say: 'Select Joint {B}, choose Cylinder under Attach, then click where the base goes.',
            control: control.cylinder,
          },
        ],
      },
      makeItRun(
        ['C'],
        'drive',
        'A cylinder is driven at the square joint between its barrel and rod.',
        'the cylinder’s square joint'
      ),
    ],
    learned: ['Cylinders', 'Driving a cylinder'],
  },
  {
    id: 'bell-crank',
    title: 'Bell Crank',
    section: 'builds',
    blurb: 'Two arms welded on one pivot turn a push into a swing.',
    minutes: 2,
    start: 'bell-crank',
    ground: ['A', 'B'],
    points: { A: [-3, -1], B: [0, 0], C: [0, 2], D: [2.4, 0] },
    shape: [
      ['B', 'C'],
      ['B', 'D'],
      ['A', 'C'],
    ],
    steps: [
      {
        title: 'Find What’s Wrong',
        why: 'When a mechanism cannot run, Analysis Setup says why.',
        tasks: [
          {
            kind: 'event',
            event: 'setup-open',
            say: 'Choose Analysis Setup on the playback bar and read the first issue.',
          },
        ],
      },
      {
        title: 'Weld the Arms',
        why: 'A Welded joint fuses its links into one rigid body.',
        tasks: [
          {
            kind: 'joint-type',
            at: 'B',
            type: 'welded',
            say: 'Select Joint {B} and set Joint Type to Welded.',
            control: control.welded,
          },
        ],
      },
      {
        title: 'Run It',
        why: 'With the arms welded, one input moves everything.',
        tasks: [play],
      },
    ],
    learned: ['Analysis Setup', 'Welded joints'],
  },
  {
    id: 'six-bar',
    title: 'Six-Bar',
    section: 'builds',
    blurb: 'Two more links on a four-bar’s coupler make a new motion.',
    minutes: 3,
    start: 'running-four-bar',
    ground: ['A', 'D'],
    points: { ...FOUR_BAR_POINTS, E: [-0.505, 1.91], F: [2, 4.8], G: [3.5, 1.5] },
    shape: [
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'D'],
      ['E', 'F'],
      ['F', 'G'],
    ],
    mustMove: ['E', 'F'],
    steps: [
      {
        title: 'Attach a Tracer Point',
        why: 'A tracer point is a joint fixed on a link. It can trace a path or take new links.',
        tasks: [
          {
            kind: 'tracer',
            on: ['B', 'C'],
            to: 'E',
            say: 'Select Link {BC} and choose Tracer under Attach.',
            control: control.tracer,
          },
        ],
      },
      {
        title: 'Attach Two Links',
        why: 'Links attached to a tracer point are carried along the coupler’s path.',
        tasks: [
          {
            kind: 'attach-link',
            at: 'E',
            to: 'F',
            say: 'Attach a link at Joint {E}, up and to the right.',
            control: control.link,
          },
          {
            kind: 'attach-link',
            at: 'F',
            to: 'G',
            say: 'Attach a link at Joint {F}, down and to the right.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Make It Run',
        why: 'Grounding the new end gives the extra links one way to move.',
        tasks: [ground('G'), play],
      },
    ],
    learned: ['Tracer points', 'Growing a mechanism'],
  },
  {
    id: 'kinematic',
    title: 'Kinematic Analysis',
    section: 'kinematic',
    blurb: 'Trace a path, read velocity, and compare a change.',
    minutes: 4,
    start: 'running-four-bar',
    ground: ['A', 'D'],
    points: { ...FOUR_BAR_POINTS, E: [-0.505, 1.91] },
    shape: [
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'D'],
    ],
    steps: [
      {
        title: 'Attach a Tracer Point',
        why: 'A tracer point marks a spot on a link so you can follow it.',
        tasks: [
          {
            kind: 'tracer',
            on: ['B', 'C'],
            to: 'E',
            say: 'Select Link {BC} and choose Tracer under Attach.',
            control: control.tracer,
          },
        ],
      },
      {
        title: 'Watch Its Path',
        why: 'A tracer point draws every place it goes in one cycle.',
        tip: 'Path, under Show on Drawing, turns a path off and on.',
        tasks: [play],
      },
      {
        title: 'Read Its Velocity',
        why: 'Graphs show how fast the point moves at every moment of the cycle.',
        tasks: [
          {
            kind: 'mode',
            tab: 'kinematic',
            say: 'Open Kinematic Analysis.',
            control: control.kinematic,
          },
          {
            kind: 'select',
            at: 'E',
            graph: 'velocity',
            say: 'Select Joint {E} and read its Velocity graph.',
          },
          {
            kind: 'event',
            event: 'scrub',
            say: 'Drag the handle on the playback bar to move through the cycle.',
          },
        ],
      },
      {
        title: 'Jump to a Key Pose',
        why: 'Yellow dots on the playback bar mark where the motion reverses.',
        tasks: [
          { kind: 'event', event: 'marker', say: 'Select a yellow dot on the playback bar.' },
        ],
      },
      {
        title: 'Compare a Change',
        why: 'Dragging in analysis shows the old curve under the new one.',
        tip: 'Undo puts the design back.',
        tasks: [
          {
            kind: 'event',
            event: 'drag',
            say: 'Pause, then drag Joint {C} and watch the graph.',
          },
        ],
      },
    ],
    learned: ['Tracer points and paths', 'Velocity graphs', 'Scrubbing and key poses'],
  },
  {
    id: 'force',
    title: 'Force Analysis',
    section: 'force',
    blurb: 'Load a slider-crank and read the torque the input needs.',
    minutes: 4,
    start: 'running-slider-crank',
    ground: ['A', 'C'],
    points: { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    shape: [
      ['A', 'B'],
      ['B', 'C'],
    ],
    steps: [
      {
        title: 'Open Force Analysis',
        why: 'Force Analysis needs a load. Its setup says what is missing.',
        tasks: [
          {
            kind: 'event',
            event: 'setup-open',
            say: 'Choose Force Analysis and read why it cannot start yet.',
            control: control.forceMode,
          },
        ],
      },
      {
        title: 'Add a Force',
        why: 'A force is a load pushing on a link.',
        tasks: [
          {
            kind: 'force',
            on: ['B', 'C'],
            say: 'Select Link {BC} and choose Force under Attach.',
            control: control.force,
          },
        ],
      },
      {
        title: 'Read the Input Torque',
        why: 'The input joint’s graph shows the torque the motor must supply.',
        tasks: [
          {
            kind: 'mode',
            tab: 'force',
            say: 'Open Force Analysis.',
            control: control.forceMode,
          },
          { kind: 'select', at: 'A', say: 'Select Joint {A} and read its torque.' },
        ],
      },
      {
        title: 'Show the Reaction',
        why: 'A reaction arrow shows the force a joint carries as it moves.',
        tasks: [
          {
            kind: 'reaction',
            at: 'A',
            say: 'With Joint {A} selected, turn on Force under Show on Drawing.',
            control: control.reaction,
          },
          play,
        ],
      },
      {
        title: 'Add Mass',
        why: 'In-motion analysis adds the inertia of moving parts.',
        tasks: [
          {
            kind: 'mass',
            on: ['B', 'C'],
            say: 'Type a mass for Link {BC} in the Masses table of Force Analysis setup.',
          },
          {
            kind: 'force-mode',
            say: 'Switch the joint’s graph to In-motion.',
          },
        ],
      },
    ],
    learned: ['Forces and loads', 'Input torque', 'Reaction arrows', 'Mass and In-motion'],
  },
];

export function lessonById(id: LessonId | string | undefined): Lesson | undefined {
  return LESSONS.find((lesson) => lesson.id === id);
}

/** The lesson after this one in its shelf, then the first of the next. */
export function nextLesson(id: LessonId): Lesson | undefined {
  const at = LESSONS.findIndex((lesson) => lesson.id === id);
  return at >= 0 ? LESSONS[at + 1] : undefined;
}
