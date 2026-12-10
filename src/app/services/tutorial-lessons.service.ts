import { Injectable, signal } from '@angular/core';
import { BUILD_ORDER, BuildId } from '../model/tutorial-lessons/builds';
import { local_storage_available } from '../model/utils';
import { writeStoredFlag } from './settings.service';

const COMPLETION_PREFIX = 'tutorialCompleted:';

@Injectable({ providedIn: 'root' })
export class TutorialLessonsService {
  private readonly showing = signal(false);
  private readonly completions = signal<ReadonlySet<BuildId>>(
    new Set(
      local_storage_available()
        ? BUILD_ORDER.filter(
            ({ id }) => localStorage.getItem(COMPLETION_PREFIX + id) === 'true'
          ).map(({ id }) => id)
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

  markCompleted(id: BuildId): void {
    if (this.completed(id)) return;
    this.completions.update((ids) => new Set([...ids, id]));
    writeStoredFlag(COMPLETION_PREFIX + id, true);
  }

  completed(id: BuildId): boolean {
    return this.completions().has(id);
  }
}
