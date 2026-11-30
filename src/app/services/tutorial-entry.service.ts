import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TutorialService } from './tutorial.service';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { TutorialWorkspaceService } from './tutorial-workspace.service';
import { ExerciseLesson, TutorialMode } from '../model/tutorial-lessons/lesson';
import { TutorialDemonstrationService } from './tutorial-demonstration.service';
import { BUILDS, LOAD_STEP, TutorialBuild } from '../model/tutorial-lessons/builds';
import { SelectedTabService } from '../selected-tab.service';
import { SettingsService } from './settings.service';
import { SYNTHESIS_LESSONS } from '../model/tutorial-lessons/synthesis';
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
  private demonstration = inject(TutorialDemonstrationService);
  private loading = inject(LoadingService);
  private tabs = inject(SelectedTabService);
  private settings = inject(SettingsService);
  private leaving = false;

  browse(): void {
    if (this.tutorial.isRunning()) {
      this.tutorial.exit();
      this.lessons.catalog();
    }
    this.lessons.show();
  }

  /** Carry on where the tutorial was, or start it on a bare grid, asking first if that clears anything. */
  open(): void {
    if (this.loading.busy()) return;
    if (!this.workspace.active()) {
      void this.loading.during('Opening practice workspace…', () => {
        this.tutorial.endPractice();
        this.workspace.begin();
        this.lessons.hide();
        this.tutorial.start();
      });
      return;
    }
    const begin = () => {
      this.lessons.hide();
      this.tutorial.start();
    };
    if (this.tutorial.startWouldDiscard()) this.confirmThen(begin, this.tutorial.started);
    else begin();
  }

  chooseMode(mode: TutorialMode): void {
    this.workspace.begin();
    this.tabs.setTab(mode.id);
    this.lessons.chooseMode(mode);
  }

  openBuild(build: TutorialBuild, mode: TutorialMode, lesson?: ExerciseLesson): void {
    if (this.loading.busy()) return;
    void this.loading.during('Opening the build', () => {
      this.workspace.begin();
      this.workspace.clearPractice();
      this.tutorial.endPractice();
      this.demonstration.reset();
      this.settings.isShowID.next(true);
      this.lessons.build(build, mode, lesson);
    });
  }

  openLesson(mode: TutorialMode, lesson: ExerciseLesson): void {
    if (this.loading.busy()) return;
    if (lesson.example) {
      let build = lesson.example === 'Four-Bar' ? BUILDS['four-bar'] : BUILDS.slider;
      if (lesson.withLoad) build = { ...build, steps: [...build.steps, LOAD_STEP] };
      this.openBuild(build, mode, lesson);
      return;
    }
    void this.loading.during('Preparing the lesson…', () => {
      this.workspace.begin();
      this.tutorial.endPractice();
      this.workspace.clearPractice();
      this.demonstration.reset();
      const intro = SYNTHESIS_LESSONS[0].steps;
      if (intro && lesson.id !== SYNTHESIS_LESSONS[0].id)
        lesson = { ...lesson, steps: [intro[0], intro[1], intro[2], ...lesson.steps] };

      this.lessons.start(mode, lesson);
    });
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
          this.demonstration.reset();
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
