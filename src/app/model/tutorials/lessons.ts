import type { Lesson, LessonId, TaskControl, TaskSpec } from './lesson';

/**
 * The nine lessons, in recommended learning order.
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

  play: { icon: 'play_arrow', label: 'Play', font: true, iconOnly: true },
  stop: { icon: 'stop', label: 'Stop', font: true, iconOnly: true },
  undo: { icon: 'undo', label: 'Undo', font: true },
  kinematic: { icon: 'query_stats', label: 'Kinematic Analysis', font: true },
  flip: { icon: 'switch_force_dir', label: 'Flip Force' },
  forceMode: { icon: 'balance', label: 'Force Analysis', font: true },
} satisfies Record<string, TaskControl>;

const readTorque: TaskSpec[] = [
  { kind: 'mode', tab: 'force', say: 'Open Force Analysis.', control: control.forceMode },
  {
    kind: 'select',
    at: 'A',
    graph: 'torque',
    reading: 'torque-max',
    say: 'Select Joint {A} and use the Static tab.',
  },
];

const play: TaskSpec = {
  kind: 'event',
  event: 'play',
  say: 'Press Play on the playback bar.',
  phoneSay: 'Tap Play.',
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

/** Keep switches for the same joint together before moving to another joint. */
function makeItRun(why: string, ...tasks: TaskSpec[]): Lesson['steps'][number] {
  return {
    title: 'Make It Run',
    why,
    tasks: [...tasks, play],
  };
}

const FOUR_BAR_POINTS = { A: [-2, 0], B: [-2, 1], C: [0.99, 2.82], D: [2, 0] } as const;

export const LESSONS: readonly Lesson[] = [
  {
    id: 'four-bar',
    title: 'Four-Bar',
    section: 'linkages',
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
        why: 'Start with a short upright link. Leave room on the right for two more links.',
        tip: 'You can also right-click a part to find common editing actions.',
        tasks: [
          {
            kind: 'add-link',
            at: 'A',
            to: 'B',
            say: 'In the Edit panel, choose Link under Add, then click two points on the grid.',
            phoneSay: 'Tap Link, then tap two points to draw a short upright link.',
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
            phoneSay: 'Tap Joint {B}, choose Link, then tap where the end goes.',
            control: control.link,
          },
          {
            kind: 'attach-link',
            at: 'C',
            to: 'D',
            say: 'At Joint {C}, choose Link and place the free end.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Ground the Ends',
        why: 'Grounding the ends fixes them in place. The frame between them is the fourth bar.',
        tip: 'Selecting a part opens its properties. Use {multiSelect} to select both ends at once.',
        tasks: [ground('A'), ground('D')],
      },
      {
        title: 'Add Input and Play',
        why: 'The motor turns the first link. Watch how the other two follow.',
        tip: 'Input Speed, under Driven Input in the Edit panel, sets how fast it turns.',
        tasks: [
          input('A'),
          play,
          {
            kind: 'event',
            event: 'stop',
            say: 'Press Stop to return to the start pose.',
            phoneSay: 'Tap Stop to return to the start pose.',
            control: control.stop,
          },
        ],
      },
      {
        title: 'Change the Design',
        why: 'Change the shape of the mechanism, then use Undo to restore it.',
        tasks: [
          {
            kind: 'event',
            event: 'drag',
            target: 'C',
            say: 'Drag Joint {C} farther from Joint {B}.',
          },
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
        why: 'The red Y curve shows how fast Joint B moves up or down.',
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
            graph: 'velocity',
            reading: 'velocity-y-max',
            say: 'Select Joint {B} and find its Velocity graph. Use X & Y Components.',
          },
          {
            kind: 'event',
            event: 'scrub',
            say: 'Drag the playback handle to the highest velocity on the red Y curve.',
            phoneSay: 'Pull up the graph, then drag the slider to the peak of the red Y curve.',
          },
        ],
      },
    ],
    learned: [
      'Build a four-bar with the frame as the fourth link',
      'Ground joints and add an input',
      'Play, drag and undo',
      'Read a Velocity graph',
    ],
  },
  {
    id: 'slider-crank',
    title: 'Slider-Crank',
    section: 'slides',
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
            say: 'Choose Link and draw a short crank pointing up.',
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

            say: 'At Joint {B}, choose Link and end the rod level with Joint {A}.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Let Joint C Slide',
        why: 'Ground the guide so the pin can slide along a fixed line while the rod turns.',
        tasks: [
          {
            kind: 'joint-type',
            at: 'C',
            type: 'pin-in-slot',
            say: 'Select Joint {C} and set Joint Type to Pin-in-slot.',
            phoneSay: 'Tap Joint {C}, pull up the sheet and set Joint Type to Pin-in-slot.',
            control: control.pinInSlot,
          },
          ground('C'),
        ],
      },
      makeItRun(
        'Watch {C} slide back and forth as the rod changes angle.',
        ground('A'),
        input('A')
      ),
    ],
    learned: ['Pin-in-slot joints', 'Grounding a slot'],
  },
  {
    id: 'slotted-lever',
    title: 'Slotted Lever',
    section: 'slides',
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
            say: 'Choose Link and draw a short crank pointing up.',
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
            say: 'Draw a separate long Link close to Joint {B}. Leave room on both sides of the pin.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Place B in a Slot',
        why: 'Place in Slot cuts a slot in a link for the selected joint.',
        tip: 'You can also drag Joint {B} onto Link {CD} to place it in the slot.',
        tasks: [
          {
            kind: 'place-in-slot',
            at: 'B',
            on: ['C', 'D'],
            say: 'Select Joint {B}, choose Place in Slot under Actions, then click Link {CD} near the pin.',
            phoneSay:
              'Tap Joint {B}, open the sheet and choose Place in Slot. Tap Link {CD} near the pin.',
            control: control.placeInSlot,
          },
        ],
      },
      makeItRun(
        'Watch the slot itself swing around Joint {C} as the pin slides along it.',
        ground('A'),
        input('A'),
        ground('C')
      ),
    ],
    learned: ['Place in Slot', 'Slots in moving links'],
  },
  {
    id: 'scotch-yoke',
    title: 'Scotch Yoke',
    section: 'slides',
    blurb: 'A crank in a slotted yoke makes straight back-and-forth motion.',
    minutes: 2,
    start: 'scotch-yoke',
    points: { A: [-2.4, 0], B: [-1.15, 0], C: [-1.15, -2.3], D: [-1.15, 2.3] },
    shape: [
      ['A', 'B'],
      ['C', 'D'],
    ],
    mustMove: ['B', 'D'],
    steps: [
      {
        title: 'Slide Without Turning',
        why: 'The pin can turn in its slot. A Prismatic guide keeps the yoke upright as it slides.',
        tasks: [
          {
            kind: 'joint-type',
            at: 'C',
            type: 'prismatic',
            say: 'Select Joint {C} and set Joint Type to Prismatic.',
            phoneSay: 'Tap Joint {C}, pull up the sheet and set Joint Type to Prismatic.',
            control: control.prismatic,
          },
          ground('C'),
        ],
      },
      makeItRun(
        'Follow B up and down inside the slot. Which way does the yoke move?',
        ground('A'),
        input('A')
      ),
    ],
    learned: ['Prismatic joints', 'Turning rotation into straight-line motion'],
  },
  {
    id: 'cylinder-link',
    title: 'Cylinder-Powered Link',
    section: 'slides',
    blurb: 'A hydraulic cylinder swings a link back and forth.',
    minutes: 2,
    start: 'cylinder-link',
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
            say: 'Select Joint {B}, choose Cylinder under Attach, then place the base down and to the right.',
            control: control.cylinder,
          },
        ],
      },
      makeItRun(
        'Watch the arm swing as the cylinder extends and retracts.',
        ground('C'),
        input('drive', 'Joint {drive}, the square between the barrel and rod')
      ),
    ],
    learned: ['Cylinders', 'Driving a cylinder'],
  },
  {
    id: 'bell-crank',
    title: 'Bell Crank',
    section: 'linkages',
    blurb: 'Two arms welded on one pivot turn a push into a swing.',
    minutes: 2,
    start: 'bell-crank',
    points: { A: [-3, -1], B: [0, 0], C: [0, 2], D: [2.4, 0] },
    shape: [
      ['B', 'C'],
      ['B', 'D'],
      ['A', 'C'],
    ],
    steps: [
      {
        title: 'Find What’s Wrong',
        why: 'The cylinder drives one arm. What keeps the other arm from swinging independently?',
        tasks: [
          {
            kind: 'event',
            event: 'setup-open',
            say: 'Choose Analysis Setup on the playback bar and read the first issue.',
            phoneSay: 'Tap Kin and read the first issue in Analysis Setup.',
          },
        ],
      },
      {
        title: 'Weld the Arms',
        why: 'Arm BD is free to swing on its own. Welding keeps both arms and makes them turn together.',
        tasks: [
          {
            kind: 'joint-type',
            at: 'B',
            type: 'welded',
            say: 'Select Joint {B} and set Joint Type to Welded.',
            phoneSay: 'Tap Joint {B}, pull up the sheet and set Joint Type to Welded.',
            control: control.welded,
          },
        ],
      },
      {
        title: 'Run It',
        why: 'Check that the degrees of freedom dropped from two to one. Both arms now turn together around B.',
        tasks: [play],
      },
    ],
    learned: ['Analysis Setup', 'Welded joints'],
  },
  {
    id: 'six-bar',
    title: 'Six-Bar',
    section: 'linkages',
    blurb: 'Two more links on a four-bar’s coupler make a new motion.',
    minutes: 3,
    start: 'running-four-bar',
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
        why: 'The middle link BC is the coupler. A tracer marks a point fixed to it without adding another link.',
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
        why: 'Use the loop traced by E to drive two more links with the same input.',
        tasks: [
          {
            kind: 'attach-link',
            at: 'E',
            to: 'F',
            say: 'At Joint {E}, choose Link and draw up and to the right.',
            control: control.link,
          },
          {
            kind: 'attach-link',
            at: 'F',
            to: 'G',
            say: 'At Joint {F}, choose Link and draw down and to the right.',
            control: control.link,
          },
        ],
      },
      {
        title: 'Make It Run',
        why: 'Watch E follow its loop while F swings in an arc around G.',
        tasks: [ground('G'), play],
      },
    ],
    learned: ['Tracer points', 'Growing a mechanism'],
  },
  {
    id: 'kinematic',
    title: 'Kinematic Analysis',
    section: 'analysis',
    blurb: 'Trace a path, read velocity, and compare a change.',
    minutes: 4,
    start: 'running-four-bar',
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
        tip: 'Path, under Show on Drawing, turns a path off and on.',
        tasks: [
          {
            kind: 'tracer',
            on: ['B', 'C'],
            to: 'E',
            say: 'Select Link {BC} and choose Tracer under Attach.',
            control: control.tracer,
          },
          {
            kind: 'trace-velocity',
            at: 'E',
            say: 'Select Joint {E} and turn on Velocity under Show on Drawing.',
            phoneSay: 'Tap Joint {E}, open the sheet and turn on Velocity under Show on Drawing.',
            control: { icon: 'vector_velocity', label: 'Velocity' },
          },
        ],
      },
      {
        title: 'Watch Its Path',
        why: 'Follow E around its loop. Where does it seem to move fastest?',
        tasks: [
          play,
          {
            kind: 'event',
            event: 'stop',
            say: 'Press Stop to return to the start pose.',
            phoneSay: 'Tap Stop to return to the start pose.',
            control: control.stop,
          },
        ],
      },
      {
        title: 'Read Its Velocity',
        why: 'Under Velocity, Magnitude shows speed. Find MAX, then drag the handle to a peak. Where is E moving fastest?',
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
            reading: 'speed-max',
            say: 'Select Joint {E} and read its Velocity graph.',
          },
          {
            kind: 'event',
            event: 'scrub',
            say: 'Drag the handle on the playback bar to move through the cycle.',
            phoneSay: 'Pull up the graph and drag the slider through the cycle.',
          },
        ],
      },
      {
        title: 'Jump to a Key Pose',
        why: 'The rocker CD reverses at each yellow dot. Does E stop there too? Check its speed.',
        tasks: [
          { kind: 'event', event: 'marker', say: 'Select a yellow dot on the playback bar.' },
          {
            kind: 'select',
            at: 'E',
            graph: 'velocity',
            say: 'In Kinematic Analysis, select Joint {E} and read its speed under Velocity.',
          },
        ],
        observe:
          'Joint C stops when rocker CD reverses, while E slows to near a local minimum instead of zero because the crank still drives B.',
      },
      {
        title: 'Compare a Change',
        why: 'Does moving C make Joint E faster or slower at its slowest point?',
        tasks: [
          {
            kind: 'select',
            at: 'E',
            graph: 'velocity',
            reading: 'speed-min',
            say: 'Select Joint {E} in Kinematic Analysis.',
          },
          {
            kind: 'event',
            event: 'drag',
            target: 'C',
            say: 'Drag Joint {C} farther down. Watch Magnitude under Velocity.',
          },
        ],
      },
      {
        title: 'Compare Joint and Link Graphs',
        why: 'Switch from following a single point to seeing how a whole link moves.',
        tasks: [
          {
            kind: 'select',
            at: 'E',
            graph: 'velocity',
            say: 'Select Joint {E} and look at its Velocity graph.',
          },
          {
            kind: 'select',
            on: ['B', 'C'],
            graph: 'link',
            say: 'Select Link {BC} and look at its Angular Velocity graph under Rotation.',
          },
        ],
        observe:
          'Selecting a joint shows the motion of that point. Selecting a link shows how it rotates and how its center of mass moves.',
      },
    ],
    learned: ['Tracer points and paths', 'Joint and link graphs', 'Scrubbing and key poses'],
  },
  {
    id: 'force',
    title: 'Force Analysis',
    section: 'analysis',
    blurb: 'Place a load, double it, and compare the torque the motor needs.',
    minutes: 4,
    start: 'running-slider-crank',
    points: { A: [-2, 0], B: [-2, 1], C: [2, 0] },
    shape: [
      ['A', 'B'],
      ['B', 'C'],
    ],
    steps: [
      {
        title: 'Find the Missing Load',
        why: 'What must the motor overcome? This mechanism has no applied force and its parts have no mass.',
        tasks: [
          {
            kind: 'event',
            event: 'setup-open',
            say: 'Open Force Analysis and find the issue in Setup.',
            control: control.forceMode,
          },
        ],
        observe: 'With no load to balance, the required torque is zero.',
      },
      {
        title: 'Apply a Force',
        why: 'Apply a 1 N load that pushes down on the rod.',
        tip: 'In Reference Frame, Link makes the force rotate with the link. Grid keeps the force pointing in a fixed direction as the link turns.',
        tasks: [
          {
            kind: 'force',
            on: ['B', 'C'],
            say: 'Select Link {BC} and choose Force under Attach.',
            control: control.force,
          },
          {
            kind: 'flip-force',
            on: ['B', 'C'],
            say: 'Select the arrow and choose Flip Force to point it toward the rod.',
            phoneSay: 'Tap the arrow, open the sheet and choose Flip Force.',
            control: control.flip,
          },
        ],
      },
      {
        title: 'Read the Input Torque',
        why: 'The load stays constant, but the torque needed to balance it changes with the crank angle.',
        tasks: [
          ...readTorque,
          {
            kind: 'event',
            event: 'scrub',
            say: 'Drag the playback handle. Note MAX under Input Torque.',
            phoneSay: 'Pull up the graph and drag the slider. Read MAX under Input Torque.',
          },
        ],
        observe: 'The sign tells you which way the torque acts. How will the peak change at 2 N?',
      },
      {
        title: 'Double the Load',
        why: 'Change only the magnitude. Keep the arrow in the same place and pointing the same way.',
        tasks: [
          { kind: 'mode', tab: 'edit', say: 'Return to Edit.' },
          {
            kind: 'double-load',
            on: ['B', 'C'],
            say: 'Select the force arrow and change its magnitude to 2 N.',
            phoneSay: 'Tap the arrow, pull up the sheet and set Magnitude to 2 N.',
          },
        ],
      },
      {
        title: 'Compare the Peaks',
        why: 'Find MAX under Input Torque again. How does it compare with the 1 N result?',
        tasks: readTorque,
        observe:
          'Doubling the load doubles the torque at each crank angle when the force acts at the same spot and in the same direction.',
      },
    ],
    learned: [
      'Apply and edit a load',
      'Read input torque at different crank angles',
      'Compare peak torque for two loads',
    ],
  },
];

export function lessonById(id: LessonId | string | undefined): Lesson | undefined {
  return LESSONS.find((lesson) => lesson.id === id);
}
