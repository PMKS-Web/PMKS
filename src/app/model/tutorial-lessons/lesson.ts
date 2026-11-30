import { TabID } from '../../selected-tab.service';

export type PracticePart = 'input' | 'joint' | 'slider' | 'link' | 'output' | 'force';
export type Demonstration =
  | 'positions'
  | 'generate'
  | 'preview'
  | 'branch'
  | 'insert'
  | 'load'
  | 'play'
  | 'resize'
  | 'hold'
  | 'mass'
  | 'speed';

export interface LessonCue {
  readonly control: string;
  readonly mode?: TabID;
  readonly part?: PracticePart;
  readonly along?: number;
  readonly demonstrate?: Demonstration;
}

export interface LessonStep {
  readonly title: string;
  readonly tasks: readonly string[];
  readonly checkpoint: string;
  readonly cue: LessonCue;
}

interface LessonSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export interface ExerciseLesson extends LessonSummary {
  readonly example?: 'Four-Bar' | 'Slider-Crank';
  readonly withLoad?: boolean;
  readonly steps: readonly [LessonStep, ...LessonStep[]];
}

export type TutorialLesson = ExerciseLesson | (LessonSummary & { readonly steps?: never });

export interface TutorialMode {
  readonly id: TabID;
  readonly title: string;
  readonly icon: string;
  readonly gridHint: string;
  readonly description: string;
  readonly lessons: readonly TutorialLesson[];
}
