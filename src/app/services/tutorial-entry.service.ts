import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TutorialService } from './tutorial.service';
import { TutorialLessonsService } from './tutorial-lessons.service';
// eslint-disable-next-line no-restricted-imports -- MatDialog.open needs the dialog's class
import { TutorialClearComponent } from '../component/MODALS/tutorial-clear/tutorial-clear.component';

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

  browse(): void {
    if (this.tutorial.isRunning()) {
      this.tutorial.exit();
      this.lessons.catalog();
    }
    this.lessons.show();
  }

  /** Carry on where the tutorial was, or start it on a bare grid, asking first if that clears anything. */
  open(): void {
    const begin = () => {
      this.lessons.hide();
      this.tutorial.start();
    };
    if (!this.tutorial.startWouldDiscard()) {
      begin();
      return;
    }
    this.confirmThen(begin, this.tutorial.started);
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
