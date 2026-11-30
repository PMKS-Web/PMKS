import { Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { ExerciseLesson, TutorialMode } from '../model/tutorial-lessons/lesson';
import { TabID } from '../selected-tab.service';

import { TutorialBuild } from '../model/tutorial-lessons/builds';

type LessonPage =
  | { kind: 'catalog' }
  | { kind: 'build'; build: TutorialBuild; mode: TutorialMode; lesson?: ExerciseLesson }
  | { kind: 'mode'; mode: TutorialMode; area: 'panel' | 'grid' }
  | { kind: 'lesson'; mode: TutorialMode; lesson: ExerciseLesson; step: number }
  | { kind: 'complete'; mode: TutorialMode; lesson: ExerciseLesson };

@Injectable({ providedIn: 'root' })
export class TutorialLessonsService {
  private readonly showing = signal(false);
  private readonly page = signal<LessonPage>({ kind: 'catalog' });
  private readonly completions = signal<ReadonlySet<string>>(new Set());
  private readonly modeRequests = new Subject<TabID>();

  readonly visible = this.showing.asReadonly();
  readonly current = this.page.asReadonly();
  readonly modeRequested = this.modeRequests.asObservable();

  show(): void {
    this.showing.set(true);
  }

  hide(): void {
    this.showing.set(false);
  }

  catalog(): void {
    this.page.set({ kind: 'catalog' });
  }

  chooseMode(mode: TutorialMode): void {
    this.page.set({ kind: 'mode', mode, area: 'panel' });
  }

  tourArea(area: 'panel' | 'grid'): void {
    const page = this.page();
    if (page.kind === 'mode') this.page.set({ ...page, area });
  }

  requestMode(mode: TabID): void {
    this.modeRequests.next(mode);
  }

  build(build: TutorialBuild, mode: TutorialMode, lesson?: ExerciseLesson): void {
    this.page.set({ kind: 'build', build, mode, lesson });
  }

  start(mode: TutorialMode, lesson: ExerciseLesson): void {
    this.page.set({ kind: 'lesson', mode, lesson, step: 0 });
  }

  previous(): void {
    const current = this.page();
    if (current.kind === 'lesson' && current.step > 0) {
      this.page.set({ ...current, step: current.step - 1 });
    }
  }

  next(): void {
    const current = this.page();
    if (current.kind !== 'lesson') return;
    const { mode, lesson, step } = current;
    if (step + 1 < lesson.steps.length) {
      this.page.set({ ...current, step: step + 1 });
      return;
    }
    this.completions.update((ids) => new Set([...ids, lesson.id]));
    this.page.set({ kind: 'complete', mode, lesson });
  }

  completed(lessonId: string): boolean {
    return this.completions().has(lessonId);
  }
}
