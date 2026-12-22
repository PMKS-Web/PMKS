import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
  MatDialogState,
  MatDialogTitle,
} from '@angular/material/dialog';
import { DialogButtonComponent } from '../../BLOCKS/dialog-button/dialog-button.component';
import { selectAll } from '../../BLOCKS/select-all';
import { copyText } from '../../../services/copy-text';

/** The link the browser would not copy. */
export interface ProjectLinkData {
  url: string;
}

/**
 * Share Project's way out when the browser refuses the copy.
 *
 * The link is shown selected, so copying it by hand is one keystroke or one
 * long press, and Copy Link tries again from a fresh click -- which is often
 * all a refusal needed. It says, as the success message does, that the link is
 * the project as it is now: a reader who edits after sharing should not expect
 * the link to follow.
 */
@Component({
  selector: 'app-project-link',
  templateUrl: './project-link.component.html',
  styleUrl: './project-link.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DialogButtonComponent,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
  ],
})
export class ProjectLinkComponent implements AfterViewInit {
  protected readonly data = inject<ProjectLinkData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ProjectLinkComponent, boolean>>(MatDialogRef);
  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('link');
  /** Set when Copy Link was refused again, so the reader is told rather than left guessing. */
  protected readonly refusedAgain = signal(false);

  static openIn(dialog: MatDialog, url: string): MatDialogRef<ProjectLinkComponent, boolean> {
    return dialog.open(ProjectLinkComponent, {
      width: '480px',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: false,
      data: { url } satisfies ProjectLinkData,
    });
  }

  ngAfterViewInit(): void {
    this.selectLink();
  }

  protected selectLink(): void {
    const field = this.field().nativeElement;
    field.focus();
    selectAll(field);
    // Selecting scrolls to the end of the link; its start is the part a reader recognizes.
    field.scrollTop = 0;
  }

  /** Answers true through the dialog when the copy went through this time. */
  protected async copy(): Promise<void> {
    const copied = await copyText(this.data.url, {
      shouldFallback: () => this.ref.getState() === MatDialogState.OPEN,
    });
    // Done or Escape may have closed the dialog while permission was pending.
    if (this.ref.getState() !== MatDialogState.OPEN) return;
    if (copied) {
      this.ref.close(true);
      return;
    }
    this.refusedAgain.set(true);
    this.selectLink();
  }
}
