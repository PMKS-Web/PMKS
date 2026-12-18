import { Injectable, signal } from '@angular/core';
import type { Lesson, LessonId } from '../model/tutorials/lesson';
import { LESSONS } from '../model/tutorials/lessons';
import { local_storage_available } from '../model/utils';
import { writeStoredFlag } from './settings.service';

const COMPLETION_PREFIX = 'tutorialCompleted:';

/** The tutorial catalog: whether it is showing, and which lessons are finished on this machine. */
@Injectable({ providedIn: 'root' })
export class TutorialLessonsService {
  private readonly showing = signal(false);
  private readonly focusTick = signal(0);
  private readonly completions = signal<ReadonlySet<LessonId>>(
    new Set(
      local_storage_available()
        ? LESSONS.filter(({ id }) => localStorage.getItem(COMPLETION_PREFIX + id) === 'true').map(
            ({ id }) => id
          )
        : []
    )
  );

  readonly visible = this.showing.asReadonly();
  /** Bumped when the right drawer finishes opening so the catalog can take focus. */
  readonly focusRequest = this.focusTick.asReadonly();

  show(): void {
    this.showing.set(true);
  }

  hide(): void {
    this.showing.set(false);
  }

  requestFocus(): void {
    this.focusTick.update((count) => count + 1);
  }

  markCompleted(id: LessonId): void {
    if (this.completed(id)) return;
    this.completions.update((ids) => new Set([...ids, id]));
    writeStoredFlag(COMPLETION_PREFIX + id, true);
  }

  /** Offer an unfinished lesson in learning order, with a route into analysis. */
  recommendedAfter(id: LessonId): Lesson[] {
    const at = LESSONS.findIndex((lesson) => lesson.id === id);
    const ordered = [...LESSONS.slice(at + 1), ...LESSONS.slice(0, at)];
    const [next, ...rest] = ordered.filter((lesson) => !this.completed(lesson.id));
    if (!next) return [];

    const second = rest.find((lesson) => lesson.section === 'analysis') ?? rest[0];
    return second ? [next, second] : [next];
  }

  completed(id: LessonId): boolean {
    return this.completions().has(id);
  }
}
