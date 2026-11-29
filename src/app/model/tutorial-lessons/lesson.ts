import { TabID } from '../../selected-tab.service';

export interface LessonStep {
  readonly title: string;
  readonly tasks: readonly string[];
  readonly checkpoint: string;
}

interface LessonSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export interface ExerciseLesson extends LessonSummary {
  readonly example?: string;
  readonly steps: readonly [LessonStep, ...LessonStep[]];
}

export type TutorialLesson = ExerciseLesson | (LessonSummary & { readonly steps?: never });

export interface TutorialMode {
  readonly id: TabID;
  readonly title: string;
  readonly icon: string;
  readonly description: string;
  readonly lessons: readonly TutorialLesson[];
}
