import { TabID } from '../../selected-tab.service';
import { TutorialLesson } from './lesson';

export const SYNTHESIS_LESSONS: readonly TutorialLesson[] = [
  {
    id: 'three-positions',
    title: 'Synthesize from three positions',
    description: 'Give an end-effector link three targets and generate candidate linkages.',
    steps: [
      {
        title: 'Set up the end-effector link',
        cue: { control: 'synthesis-kind' },
        tasks: [
          'Open Synthesis and choose Motion — 3 Positions.',
          'In End-effector Link, enter 5 for Length and select Center as the Fixed Reference. Use the same length unit for all coordinates in this exercise.',
        ],
        checkpoint:
          'Each X and Y pair will locate the center of the same rigid link. Its angle can change at each location.',
      },
      {
        title: 'Enter three targets',
        cue: { control: 'position-fields', demonstrate: 'positions' },
        tasks: [
          'In Positions, enter X = 0, Y = 0, and angle = 0 deg for position 1.',
          'Enter X = 4, Y = 2, and angle = 25 deg for position 2.',
          'Enter X = 7, Y = 7, and angle = 50 deg for position 3. Press Enter or leave the last field to commit it.',
        ],
        checkpoint:
          'You can see three end-effector positions on the grid, and Generate Solutions is available.',
      },
      {
        title: 'Generate solutions',
        cue: { control: 'generate', demonstrate: 'generate' },
        tasks: [
          'Keep the default Requirements for a new design and select Generate Solutions.',
          'Read how many targets the selected candidate reaches. If you have several candidates, select a second one and compare its footprint on the grid.',
        ],
        checkpoint:
          'A repeatable target set can yield several linkages. Check which positions each candidate reaches before choosing one.',
      },
      {
        title: 'Preview the motion',
        cue: { control: 'synthesis-preview', demonstrate: 'preview' },
        tasks: [
          'Watch the preview, pausing near each target mark. Use Scrub Preview to inspect a target one pose at a time.',
          'Compare the moving end-effector link with the target outlines. Look at its path between the positions as well.',
        ],
        checkpoint:
          'The targets specify three positions and orientations. The linkage geometry determines the motion between them.',
      },
    ],
  },
  {
    id: 'compare-solutions',
    title: 'Compare and constrain solutions',
    description: 'Choose a candidate by travel, pivot placement, and fit.',
    steps: [
      {
        title: 'Compare candidates on the grid',
        cue: { control: 'candidates', demonstrate: 'preview' },
        tasks: [
          'Use the positions and solutions from Synthesize from three positions.',
          'If there is only one candidate, turn off Coupler pinned at the link’s ends in Requirements and generate solutions again.',
          'Browse the candidates and preview two of them. Compare the grounded pins and open Link Lengths to compare the moving members.',
        ],
        checkpoint:
          'Candidates can reach the same targets while needing different space for their ground pins and sweeps.',
      },
      {
        title: 'Check the assembly branch',
        cue: { control: 'assembly', demonstrate: 'branch' },
        tasks: [
          'For a candidate with an Assembly Branch choice, switch branches and scrub the preview.',
          'Compare the target indicators between branches and choose the branch that reaches more of the targets in one sweep.',
        ],
        checkpoint:
          'An assembly branch changes how the links fit together. A target can be reachable on one branch and missed on another.',
      },
      {
        title: 'Constrain the grounded pins',
        cue: { control: 'requirements' },
        tasks: [
          'In Requirements, try Ground pins inside a region. Draw or size the region to cover the space where pivots could be mounted.',
          'Generate Solutions again. Compare the viable placements with your first search. Enlarge the region and repeat if it yields no candidates.',
        ],
        checkpoint:
          'A mounting constraint can rule out a candidate that fits the motion. The position targets stay the same across the two searches.',
      },
    ],
  },
  {
    id: 'insert-solution',
    title: 'Insert and verify a design',
    description: 'Choose an input, insert the solution, and check the resulting motion.',
    steps: [
      {
        title: 'Decide how to drive it',
        cue: { control: 'input-link', demonstrate: 'preview' },
        tasks: [
          'Generate solutions using the first Synthesis lesson. Select one with a usable preview.',
          'Look for an Input Joint choice and compare the available pins. When offered, try Add Input Link to see how a driver can be added to the four-bar.',
        ],
        checkpoint:
          'The end-effector targets describe the output. The input determines how the linkage is driven through that motion.',
      },
      {
        title: 'Insert into the drawing',
        cue: { control: 'insert', demonstrate: 'insert' },
        tasks: [
          'Preview the selected candidate at the pose you want to inspect, then select Insert into Grid.',
          'Switch to Edit and select one of the new joints. Use Undo if you want to remove the insertion.',
        ],
        checkpoint:
          'The generated members are now editable joints and links on the grid. Inserting adds them to the drawing history.',
      },
      {
        title: 'Verify the inserted mechanism',
        cue: {
          control: 'play',
          mode: TabID.ANALYZE,
          part: 'link',
          along: 0.24,
          demonstrate: 'play',
        },
        tasks: [
          'Open the Kinematic Analysis status chip to check the inserted mechanism. Follow any listed setup fix.',
          'When it is ready, select the end-effector link. Use the transport to compare its motion against the targets you entered.',
        ],
        checkpoint:
          'Preview helps compare candidates. Kinematic Analysis measures the motion of the mechanism you actually inserted.',
      },
    ],
  },
];
