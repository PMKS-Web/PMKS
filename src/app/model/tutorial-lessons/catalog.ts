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
    description: 'Build an idea on the grid and refine the geometry.',
    lessons: EDIT_LESSONS,
  },
  {
    id: TabID.SYNTHESIZE,
    title: 'Synthesis',
    icon: 'architecture',
    description: 'Start with the motion you want and design a linkage to produce it.',
    lessons: SYNTHESIS_LESSONS,
  },
  {
    id: TabID.ANALYZE,
    title: 'Kinematic Analysis',
    icon: 'show_chart',
    description: 'Play the mechanism and measure how its parts move.',
    lessons: KINEMATIC_LESSONS,
  },
  {
    id: TabID.FORCE,
    title: 'Force Analysis',
    icon: 'balance',
    description: 'Apply loads, study reactions, and find the effort at the input.',
    lessons: FORCE_LESSONS,
  },
];
