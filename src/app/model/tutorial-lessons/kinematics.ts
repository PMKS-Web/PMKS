import { TabID } from '../../selected-tab.service';
import { TutorialLesson } from './lesson';

export const KINEMATIC_LESSONS: readonly TutorialLesson[] = [
  {
    id: 'playback',
    title: 'Play and inspect a cycle',
    description: 'Check setup, control playback, and find a repeatable pose.',
    example: 'Four-Bar',
    steps: [
      {
        title: 'Check what can run',
        cue: { control: 'kinematics', part: 'input' },
        tasks: [
          'Open Four-Bar or use your guided four-bar. In the mode strip, open the status chip beside Kinematic Analysis.',
          'Read the status for the mechanism. If it lists a fix, open the issue to see what the solver needs and which parts are involved.',
        ],
        checkpoint:
          'Ready means PMKS can solve motion for that mechanism. The setup drawer points to the missing conditions when it cannot.',
      },
      {
        title: 'Find a pose in the cycle',
        cue: { control: 'scrubber', part: 'output', along: 0.26, demonstrate: 'play' },
        tasks: [
          'Switch to Kinematic Analysis. Press Play and then Pause when the output link is near the end of its travel.',
          'Move the scrubber a little in each direction. Compare what the input and output links do near that turning point.',
        ],
        checkpoint: 'The input can continue turning while the output slows to a stop and reverses.',
      },
      {
        title: 'Return to a known frame',
        cue: { control: 'rewind', part: 'input', along: 0 },
        tasks: [
          'Use the time field or scrubber to revisit the same pose, then select Return to Start.',
          'Play again and compare the first frame with the position used in Edit.',
        ],
        checkpoint:
          'The start pose is your reference for comparing runs. Scrubbing is a way to inspect a pose without editing the geometry.',
      },
    ],
  },
  {
    id: 'read-plots',
    title: 'Read joint and link plots',
    description: 'Connect a velocity plot and its vectors to the motion on the grid.',
    example: 'Slider-Crank',
    steps: [
      {
        title: 'Plot the sliding joint',
        cue: { control: 'joint-graphs', part: 'slider', along: 0.14 },
        tasks: [
          'Open Slider-Crank and switch to Kinematic Analysis. Select the moving joint on the slider guide.',
          'Expand Position and Velocity. Read the axes and compare the X and Y components with the direction of the guide.',
        ],
        checkpoint:
          'For a horizontal guide, the sliding joint changes X while Y stays nearly constant.',
      },
      {
        title: 'Find a reversal',
        cue: { control: 'vectors', part: 'slider', along: 0.48, demonstrate: 'play' },
        tasks: [
          'Scrub toward either end of the stroke. Compare the velocity before and after that point.',
          'Under Show Vectors on Drawing, turn on the velocity vector. Compare the direction of the arrow with the sign of the plotted component.',
        ],
        checkpoint:
          'At the end of the stroke, velocity along the guide crosses zero. The arrow reverses as the slider starts moving back.',
      },
      {
        title: 'Read rotation and translation',
        cue: { control: 'rotation', part: 'link', along: 0.24 },
        tasks: [
          'Select the connecting rod. Open Angular Velocity under Rotation, then switch to Center of Mass and open Center of Mass Velocity.',
          'Scrub to the same time in both views and compare the plotted units.',
        ],
        checkpoint:
          'Angular velocity measures how fast the link turns. Center of mass velocity measures how fast one point on the link moves through the grid.',
      },
    ],
  },
  {
    id: 'export-motion',
    title: 'Compare and export motion',
    description:
      'Measure the effect of a different input speed and take the results into a report.',
    example: 'Four-Bar',
    steps: [
      {
        title: 'Record a baseline',
        cue: { control: 'joint-graphs', part: 'joint', along: 0.23 },
        tasks: [
          'Open Four-Bar and select a moving joint in Kinematic Analysis. Use its Velocity plot to record a peak speed and the time it occurs.',
          'Use Return to Start, then select the driven joint in Edit and note the speed and unit in Input Settings.',
        ],
        checkpoint:
          'Record the units with every value. A time in seconds and a speed in distance per second answer different questions.',
      },
      {
        title: 'Change the input speed',
        cue: {
          control: 'input-settings',
          mode: TabID.EDIT,
          part: 'input',
          along: 0,
          demonstrate: 'speed',
        },
        tasks: [
          'Double the input speed in the same unit. Run the mechanism again and measure the same peak on the same joint.',
          'Compare the path and the timing of the two runs.',
        ],
        checkpoint:
          'With unchanged geometry, doubling a constant input speed gives the same path, half the cycle time, and roughly twice the velocity at the corresponding pose.',
      },
      {
        title: 'Export the measurements',
        cue: { control: 'export', part: 'joint' },
        tasks: [
          'Open Export Data. Choose the mechanism and the joint you measured, then include position and velocity in the export.',
          'Open the resulting file and identify the time column, the selected joint, and the reported units.',
        ],
        checkpoint: 'The exported samples let you reproduce the comparison outside PMKS.',
      },
    ],
  },
];
