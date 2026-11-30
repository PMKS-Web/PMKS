import { TabID } from '../../selected-tab.service';
import { TutorialLesson } from './lesson';

export const FORCE_LESSONS: readonly TutorialLesson[] = [
  {
    id: 'apply-load',
    title: 'Apply a load and check setup',
    description:
      'Add a force, choose its reference frame, and get the mechanism ready for analysis.',
    example: 'Four-Bar',
    steps: [
      {
        title: 'Choose where the load acts',
        cue: { control: 'add-force', mode: TabID.EDIT, part: 'link', demonstrate: 'load' },
        tasks: [
          'The moving link between the two free pins is selected in Edit. Follow the highlight to Add Force.',
          'Use Add Force in Basic Settings to apply it at the center of mass, or right-click the link and choose Force under Attach to place it at another point.',
        ],
        checkpoint:
          'The application point follows the link. Its distance from a pivot affects the moment the force produces about that pivot.',
      },
      {
        title: 'Set magnitude and direction',
        cue: {
          control: 'force-settings',
          mode: TabID.EDIT,
          part: 'force',
          along: 0,
          demonstrate: 'load',
        },
        tasks: [
          'Select the force arrow. Set a nonzero magnitude and an angle, then choose Grid as the Reference Frame.',
          'Scrub to a pose where the link has turned. Return to Start, change Reference Frame to Link, and compare the arrow at the same pose.',
        ],
        checkpoint:
          'A Grid force keeps its direction in the drawing. A Link force turns with the body. Both stay attached to their application point.',
      },
      {
        title: 'Read the force setup',
        cue: { control: 'force-analysis', part: 'joint', along: 0.11, demonstrate: 'load' },
        tasks: [
          'Open the status chip beside Force Analysis. Read the listed checks and open any item that needs attention.',
          'When the mechanism is ready, switch to Force Analysis and select a joint carrying the load through the mechanism.',
        ],
        checkpoint:
          'A mechanism can be ready for motion before it is ready for forces. Force setup checks the load and the conditions needed to solve reactions.',
      },
    ],
  },
  {
    id: 'reactions-and-effort',
    title: 'Read reactions and input effort',
    description: 'Use a loaded mechanism to distinguish joint reactions from drive torque.',
    example: 'Slider-Crank',
    withLoad: true,
    steps: [
      {
        title: 'Follow a joint reaction',
        cue: { control: 'joint-graphs', part: 'joint', along: 0.18 },
        tasks: [
          'Your slider-crank opens in Force Analysis with a joint selected. Find its two reaction rows in the left panel.',
          'Read the link named on the row, then inspect the X and Y components at one paused pose.',
        ],
        checkpoint:
          'Each row identifies whose reaction you are reading. At a shared pin, the two members exert equal and opposite forces on each other.',
      },
      {
        title: 'Find the effort at the input',
        cue: { control: 'input-torque', part: 'input', along: 0.37, demonstrate: 'play' },
        tasks: [
          'Follow the highlight from the driven pivot to Input Torque. Use Show on Canvas to play through part of the crank motion.',
          'Compare a low-torque pose and a high-torque pose. Look at the linkage geometry and the load direction at both.',
        ],
        checkpoint:
          'The effort needed to drive the linkage can change with pose even when the applied force has constant magnitude.',
      },
      {
        title: 'Compare a force with a torque',
        cue: { control: 'joint-graphs', part: 'joint', along: 0.37 },
        tasks: [
          'Return to the reaction plot at the same pose and read its units. Compare them with the units on Input Torque.',
          'Relate the two measurements to a design choice. Use the reaction to assess loading at a joint and the torque to assess effort at a rotary drive.',
        ],
        checkpoint:
          'A force describes a push or pull. A torque describes a turning effort and includes a length in its unit.',
      },
    ],
  },
  {
    id: 'mass-and-inertia',
    title: 'Compare static and in-motion loads',
    description: 'Give a body mass and isolate the contribution of inertia.',
    example: 'Slider-Crank',
    withLoad: true,
    steps: [
      {
        title: 'Give a moving link mass',
        cue: {
          control: 'mass-settings',
          mode: TabID.EDIT,
          part: 'link',
          along: 0,
          demonstrate: 'mass',
        },
        tasks: [
          'Use Return to Start. In Edit, select a moving rigid link and enter a positive Mass in Mass Settings.',
          'Note the Mass Moment of Inertia that PMKS derives from its shape. Open the Force Analysis status chip and locate the same body in Masses.',
        ],
        checkpoint:
          'Mass governs resistance to linear acceleration. Mass moment of inertia describes resistance to angular acceleration about the center of mass.',
      },
      {
        title: 'Compare the two results at one pose',
        cue: { control: 'force-types', part: 'input', along: 0.27 },
        tasks: [
          'In Force Analysis, select the input pivot or driven link and scrub to a pose where the mechanism is moving through its stroke.',
          'Compare the Input Torque in Static and In-motion at that same pose. Keep the external load and gravity setting the same.',
        ],
        checkpoint:
          'Static balances loads as if held at the selected pose. In-motion also includes the effort associated with accelerating bodies.',
      },
      {
        title: 'Test the influence of input speed',
        cue: {
          control: 'input-settings',
          mode: TabID.EDIT,
          part: 'input',
          along: 0,
          demonstrate: 'speed',
        },
        tasks: [
          'Return to Start, change the input speed in Edit, and compare Static and In-motion again at the same mechanism pose.',
          'Match the pose on the grid for both runs. Changing input speed changes when in the cycle that pose occurs.',
        ],
        checkpoint:
          'Static effort at the same pose is independent of input speed. In-motion effort can change because the accelerations change.',
      },
    ],
  },
];
