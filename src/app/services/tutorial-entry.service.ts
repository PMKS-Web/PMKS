import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { TutorialService } from './tutorial.service';
import { TutorialLessonsService } from './tutorial-lessons.service';
import { BUILDS, BuildId } from '../model/tutorial-lessons/builds';
// eslint-disable-next-line no-restricted-imports -- MatDialog.open needs the dialog's class
import { TutorialClearComponent } from '../component/MODALS/tutorial-clear/tutorial-clear.component';

@Injectable({ providedIn: 'root' })
export class TutorialEntryService {
  private readonly tutorial = inject(TutorialService);
  private readonly lessons = inject(TutorialLessonsService);
  private readonly dialog = inject(MatDialog);
  private confirming = false;

  browse(): void {
    this.lessons.show();
  }

  open(id: BuildId = this.tutorial.build?.id ?? 'four-bar'): void {
    const build = id === 'four-bar' ? undefined : BUILDS[id];
    if (this.tutorial.build?.id === build?.id && this.tutorial.canResume()) {
      this.lessons.hide();
      this.tutorial.start();
      return;
    }

    this.confirmThen(
      () => {
        this.tutorial.build = build;
        this.lessons.hide();
        this.tutorial.restart();
      },
      this.tutorial.started && this.tutorial.build?.id === build?.id
    );
  }

  restart(): void {
    this.confirmThen(() => this.tutorial.restart(), true);
  }

  private confirmThen(begin: () => void, again: boolean): void {
    if (this.confirming) return;
    if (!this.tutorial.restartWouldDiscard()) {
      begin();
      return;
    }
    this.confirming = true;
    TutorialClearComponent.openIn(this.dialog, again)
      .afterClosed()
      .subscribe((clear) => {
        this.confirming = false;
        if (clear) begin();
      });
  }
}
