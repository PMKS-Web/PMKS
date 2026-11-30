import { TabID } from '../../selected-tab.service';
import { TutorialLesson } from './lesson';

export const EDIT_LESSONS: readonly TutorialLesson[] = [
  {
    id: 'draw-and-drive',
    title: 'Build a four-bar',
    description: 'Draw links, ground the end joints, and give the mechanism an input.',
  },
  {
    id: 'dimensions-and-holds',
    title: 'Dimension and hold a link',
    description: 'Make a precise edit, hold a length, and see which parts can still move.',
    example: 'Four-Bar',
    steps: [
      {
        title: 'Read the starting geometry',
        cue: { control: 'link-settings', part: 'output' },
        tasks: [
          'Find the grounded and moving pins on the practice four-bar. Use Return to Start if you have played the mechanism.',
          'In Edit, select a link between a grounded pin and a moving pin. Note its length and angle in Basic Settings.',
        ],
        checkpoint:
          'The length is the distance between the pins. The angle describes the direction of the link on the grid.',
      },
      {
        title: 'Change one dimension',
        cue: { control: 'link-settings', part: 'output', demonstrate: 'resize' },
        tasks: [
          'Enter a length slightly longer than the original, including the unit if you want to use a different one. Press Enter.',
          'Compare the new pin positions with the old ones. Use Undo and Redo to compare the two geometries.',
        ],
        checkpoint:
          'The grounded pin stays in place while the moving end shifts. The two adjacent links still meet at the shared pin.',
      },
      {
        title: 'Hold the length',
        cue: { control: 'length-hold', part: 'output', demonstrate: 'hold' },
        tasks: [
          'Use the padlock next to the length field, then try dragging the moving joint.',
          'Read the length again. Press the same padlock to release the hold and try a second drag.',
        ],
        checkpoint:
          'A length hold preserves one dimension. The link can still rotate about its grounded pin when its other constraints allow it.',
      },
      {
        title: 'Check the modified mechanism',
        cue: {
          control: 'play',
          mode: TabID.ANALYZE,
          part: 'output',
          along: 0.22,
          demonstrate: 'play',
        },
        tasks: [
          'Open the Kinematic Analysis status chip. If it lists a fix, read the explanation and the part it points to.',
          'If the mechanism runs, play or scrub through its travel. Compare the travel with what you expected from the new length.',
        ],
        checkpoint:
          'A dimension change can alter the range of motion even when the number and types of joints stay the same.',
      },
    ],
  },
  {
    id: 'joint-types',
    title: 'Work with pins, sliders, and welds',
    description: 'Use a slider-crank to see how Joint Type changes what can move.',
    example: 'Slider-Crank',
    steps: [
      {
        title: 'Identify the grounded joints',
        cue: { control: 'joint-type', part: 'slider' },
        tasks: [
          'Select the fixed crank pivot in the practice slider-crank. Find Joint Type and Grounded in Basic Settings.',
          'Select the joint at the sliding end. Compare its symbol and Joint Type with the fixed crank pivot.',
        ],
        checkpoint:
          'A grounded Revolute joint stays at one point and permits rotation. A grounded slider follows a line on the grid.',
      },
      {
        title: 'Aim the slider',
        cue: { control: 'slider-angle', part: 'slider' },
        tasks: [
          'With the grounded sliding joint selected, note its Slider Angle. Enter an angle about 10° away from the starting value.',
          'Watch the guide turn. Check the Kinematic Analysis status chip and try scrubbing if the mechanism is ready.',
        ],
        checkpoint:
          'When you change the guide direction, the sliding end travels along a different line. Undo returns it to the original guide.',
      },
      {
        title: 'Compare rotation and welding',
        cue: { control: 'joint-type', part: 'joint' },
        tasks: [
          'Undo the guide edit. Select the moving Revolute pin between the crank and connecting rod.',
          'Change Joint Type to Welded. Read the new setup status, then Undo to restore the revolute pin.',
        ],
        checkpoint:
          'A weld makes the two members move as one body. The restored revolute pin lets the angle between them change again.',
      },
    ],
  },
];
