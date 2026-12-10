import { Injectable, signal } from '@angular/core';
import type { LessonId } from '../model/tutorials/lesson';
import { LESSONS } from '../model/tutorials/lessons';
import { local_storage_available } from '../model/utils';
import { writeStoredFlag } from './settings.service';

const COMPLETION_PREFIX = 'tutorialCompleted:';

/** The tutorial catalog: whether it is showing, and which lessons are finished on this machine. */
@Injectable({ providedIn: 'root' })
export class TutorialLessonsService {
  private readonly showing = signal(false);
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

  show(): void {
    this.showing.set(true);
  }

  hide(): void {
    this.showing.set(false);
  }

  markCompleted(id: LessonId): void {
    if (this.completed(id)) return;
    this.completions.update((ids) => new Set([...ids, id]));
    writeStoredFlag(COMPLETION_PREFIX + id, true);
  }

  completed(id: LessonId): boolean {
    return this.completions().has(id);
  }
}
