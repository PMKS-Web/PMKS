import { Injectable, signal } from '@angular/core';
import { BuildId } from '../model/tutorial-lessons/builds';

@Injectable({ providedIn: 'root' })
export class TutorialLessonsService {
  private readonly showing = signal(false);
  private readonly completions = signal<ReadonlySet<BuildId>>(new Set());

  readonly visible = this.showing.asReadonly();
  readonly replaying = signal(false);

  show(): void {
    this.showing.set(true);
  }

  hide(): void {
    this.showing.set(false);
  }

  markCompleted(id: BuildId): void {
    this.completions.update((ids) => new Set([...ids, id]));
  }

  completed(id: BuildId): boolean {
    return this.completions().has(id);
  }
}
