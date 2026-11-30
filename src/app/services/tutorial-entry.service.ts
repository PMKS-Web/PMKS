import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TutorialService } from './tutorial.service';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { TutorialWorkspaceService } from './tutorial-workspace.service';
import { TutorialBuild } from '../model/tutorial-lessons/builds';
import { LoadingService } from './loading.service';
// eslint-disable-next-line no-restricted-imports -- MatDialog.open needs the dialog's class
import { TutorialClearComponent } from '../component/MODALS/tutorial-clear/tutorial-clear.component';
// eslint-disable-next-line no-restricted-imports -- MatDialog.open needs the dialog's class
import { TutorialExitComponent } from '../component/MODALS/tutorial-exit/tutorial-exit.component';

/**
 * Every way into the tutorial: the Edit panel's offer, its resume line, the
 * project menu and Run Tutorial Again.
 *
 * One door, because the question it asks has to be asked at all of them. The
 * project menu used to start the tutorial straight onto whatever was drawn.
 */
@Injectable({ providedIn: 'root' })
export class TutorialEntryService {
  private tutorial = inject(TutorialService);
  private lessons = inject(TutorialLessonsService);
  private dialog = inject(MatDialog);
  readonly workspace = inject(TutorialWorkspaceService);
  private loading = inject(LoadingService);
  private leaving = false;

  browse(): void {
    if (this.tutorial.isRunning()) {
      this.tutorial.exit();
      this.lessons.catalog();
    }
    this.lessons.show();
  }

  /** Carry on where the tutorial was, or start it on a bare grid, asking first if that clears anything. */
  open(build: TutorialBuild | null = this.tutorial.build ?? null): void {
    if (this.loading.busy()) return;
    const begin = () => {
      const resume =
        this.workspace.active() &&
        this.tutorial.build?.id === build?.id &&
        this.tutorial.canResume();
      if (!resume) {
        this.tutorial.endPractice();
        if (this.workspace.active()) this.workspace.clearPractice();
        else this.workspace.begin();
        this.tutorial.build = build ?? undefined;
      }
      this.lessons.hide();
      this.tutorial.start();
    };
    if (
      this.workspace.active() &&
      this.workspace.hasPracticeWork &&
      (this.tutorial.build?.id !== build?.id || !this.tutorial.canResume())
    ) {
      this.confirmThen(begin, this.tutorial.started);
    } else void this.loading.during('Opening practice workspace', begin);
  }

  chooseBuild(build: TutorialBuild): void {
    // Four-bar uses its original, geometry-independent chain recognition.
    this.open(build.id === 'four-bar' ? null : build);
  }

  exit(): void {
    if (!this.workspace.active() || this.leaving || this.loading.busy()) return;
    this.leaving = true;
    TutorialExitComponent.openIn(this.dialog, this.workspace.hasPracticeWork)
      .afterClosed()
      .subscribe((choice) => {
        this.leaving = false;
        if (!choice) return;
        void this.loading.during('Leaving the tutorial…', () => {
          this.tutorial.endPractice();
          this.lessons.hide();
          this.lessons.catalog();
          this.workspace.finish(choice === 'practice');
        });
      });
  }

  /** Start again from step one, asking first if that clears anything. */
  restart(): void {
    if (!this.tutorial.restartWouldDiscard()) {
      this.tutorial.restart();
      return;
    }
    this.confirmThen(() => this.tutorial.restart(), true);
  }

  private confirmThen(begin: () => void, again: boolean): void {
    TutorialClearComponent.openIn(this.dialog, again)
      .afterClosed()
      .subscribe((clear) => {
        if (clear) begin();
      });
  }
}
