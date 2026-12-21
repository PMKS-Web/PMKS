import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { DialogButtonComponent } from '../../BLOCKS/dialog-button/dialog-button.component';

/** Which door the reader came through: a first start, or running it again. */
export interface TutorialClearData {
  again: boolean;
  /** The lesson opens on a partly built drawing rather than an empty grid. */
  replaces: boolean;
}

/**
 * The one question the tutorial asks: may it replace the drawing?
 *
 * A lesson starts on a bare grid or on its own partly built drawing. It reads
 * every step off the drawing, so a mechanism that was already there reads as
 * steps the learner never took. Replacing is undoable, and the sentence says
 * so, because a learner who said yes by reflex should not think their work is
 * gone for good.
 */
@Component({
  selector: 'app-tutorial-clear',
  templateUrl: './tutorial-clear.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DialogButtonComponent,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
  ],
})
export class TutorialClearComponent {
  protected data = inject<TutorialClearData>(MAT_DIALOG_DATA);

  /** Answers true when the reader chose to clear the grid. */
  static openIn(
    dialog: MatDialog,
    again = false,
    replaces = false
  ): MatDialogRef<TutorialClearComponent, boolean> {
    // Sized, because a Material dialog left to itself takes most of the window
    // and two sentences do not need it.
    return dialog.open(TutorialClearComponent, {
      width: '440px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: false,
      data: { again, replaces } satisfies TutorialClearData,
    });
  }
}
