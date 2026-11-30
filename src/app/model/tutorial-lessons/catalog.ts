import { TabID } from '../../selected-tab.service';
import { EDIT_LESSONS } from './edit';
import { FORCE_LESSONS } from './forces';
import { KINEMATIC_LESSONS } from './kinematics';
import { TutorialMode } from './lesson';
import { SYNTHESIS_LESSONS } from './synthesis';

export const TUTORIAL_MODES: readonly TutorialMode[] = [
  {
    id: TabID.EDIT,
    title: 'Edit',
    icon: 'edit',
    gridHint:
      'Open the menu on empty grid to start a part. Open it on an existing joint to attach the next link. The joint letters connect each build instruction to its place on the drawing.',
    description:
      'Open the grid menu to add a part. Select a joint or link to see its dimensions and constraints in the Edit panel.',
    lessons: EDIT_LESSONS,
  },
  {
    id: TabID.SYNTHESIZE,
    title: 'Synthesis',
    icon: 'architecture',
    gridHint:
      'Place the end-effector at three positions on the grid. After generating solutions, scrub the preview to compare the moving link with those targets.',
    description:
      'The Synthesis panel holds your end-effector length, target positions and solution preview. The grid shows each target as you place it.',
    lessons: SYNTHESIS_LESSONS,
  },
  {
    id: TabID.ANALYZE,
    title: 'Kinematic Analysis',
    icon: 'show_chart',
    gridHint:
      'Pick a joint on the grid to follow its motion. Play or scrub the mechanism to read its position, velocity and acceleration at the same instant.',
    description:
      'Select a moving joint or link to open its motion plots. The transport below the grid sets the pose shown in the panel.',
    lessons: KINEMATIC_LESSONS,
  },
  {
    id: TabID.FORCE,
    title: 'Force Analysis',
    icon: 'balance',
    gridHint:
      'A force arrow starts where the load acts on a link. Pick a joint to inspect its reactions, or pick the input to see the effort needed at that pose.',
    description:
      'Select a joint to inspect reactions or the driven pivot to read input effort. The Static and In-motion tabs compare loads at the current pose.',
    lessons: FORCE_LESSONS,
  },
];
