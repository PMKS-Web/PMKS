import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TutorialService } from './tutorial.service';
import { TutorialLessonsService } from './tutorial-lessons.service';
import type { LessonId } from '../model/tutorials/lesson';
import { lessonById } from '../model/tutorials/lessons';

/**
 * Every way into a tutorial: the catalog, the project menu, the Edit panel's
 * offer and resume line, and the summary's doors to the next lesson.
 *
 * Opening a lesson that is under way on its own drawing carries on with it,
 * whichever door it came through. Starting one replaces the drawing, so a
 * drawing with work on it is asked about first.
 */
@Injectable({ providedIn: 'root' })
export class TutorialEntryService {
  private readonly tutorial = inject(TutorialService);
  private readonly lessons = inject(TutorialLessonsService);
  private readonly dialog = inject(MatDialog);
  private confirming = false;

  browse(): void {
    this.lessons.show();
  }

  /** Open a lesson, the one last open when none is named. */
  open(id: LessonId = this.tutorial.lesson.id): void {
    if (this.tutorial.canResume(id)) {
      this.lessons.hide();
      this.tutorial.resume();
      return;
    }
    const lesson = lessonById(id);
    if (!lesson) return;
    this.confirmThen(
      () => {
        this.lessons.hide();
        this.tutorial.begin(lesson);
      },
      this.tutorial.started && this.tutorial.lesson.id === id,
      !!lesson.start
    );
  }

  /** Start the open lesson over from its start drawing. */
  restart(): void {
    const lesson = this.tutorial.lesson;
    this.confirmThen(() => this.tutorial.begin(lesson), true, !!lesson.start);
  }

  private confirmThen(begin: () => void, again: boolean, replaces: boolean): void {
    if (this.confirming) return;
    if (!this.tutorial.restartWouldDiscard()) {
      begin();
      return;
    }
    this.confirming = true;
    void import('../component/MODALS/tutorial-clear/tutorial-clear.component')
      .then(({ TutorialClearComponent }) => {
        TutorialClearComponent.openIn(this.dialog, again, replaces)
          .afterClosed()
          .subscribe((clear) => {
            this.confirming = false;
            if (clear) begin();
          });
      })
      .catch(() => {
        this.confirming = false;
      });
  }
}
