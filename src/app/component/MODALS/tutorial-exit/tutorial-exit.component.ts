import { Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { DialogButtonComponent } from '../../BLOCKS/dialog-button/dialog-button.component';

export type TutorialExitChoice = 'original' | 'practice';

@Component({
  selector: 'app-tutorial-exit',
  imports: [
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
    DialogButtonComponent,
  ],
  template: `
    <h2 mat-dialog-title>Leave the tutorial?</h2>
    <div mat-dialog-content>
      @if (hasWork) {
        <p>Choose which drawing to open when you leave the practice workspace.</p>
      } @else {
        <p>Your original drawing is ready to reopen.</p>
      }
    </div>
    <div mat-dialog-actions align="end">
      <button dialogButton [mat-dialog-close]="undefined">Keep Practicing</button>
      @if (hasWork) {
        <button dialogButton="outlined" mat-dialog-close="practice">Use Tutorial Drawing</button>
      }
      <button dialogButton="filled" mat-dialog-close="original">Restore Original Drawing</button>
    </div>
  `,
})
export class TutorialExitComponent {
  protected readonly hasWork = inject<boolean>(MAT_DIALOG_DATA);

  static openIn(dialog: MatDialog, hasWork: boolean) {
    return dialog.open<TutorialExitComponent, boolean, TutorialExitChoice>(TutorialExitComponent, {
      width: '550px',
      maxWidth: 'calc(100vw - 24px)',
      autoFocus: 'dialog',
      data: hasWork,
    });
  }
}
