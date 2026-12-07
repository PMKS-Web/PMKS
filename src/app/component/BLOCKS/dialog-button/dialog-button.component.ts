import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** How much a dialog's button asks to be pressed. */
export type DialogButtonKind = 'quiet' | 'outlined' | 'filled' | 'danger';

/**
 * A button in a dialog's action row: `<button dialogButton="filled">`.
 *
 * An attribute on a real `<button>` rather than an element of its own, so
 * `mat-dialog-close`, `cdkFocusInitial` and a test's role query all reach the
 * button they always did.
 *
 * Four weights and one rule for using them: Cancel is quiet, the action the
 * dialog is asking about is filled (or danger when it clears/deletes work),
 * and a second way forward -- the library's New Tab -- is outlined.
 */
@Component({
  selector: 'button[dialogButton]',
  template: '<ng-content></ng-content>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'dialogButton',
    '[class.quiet]': "dialogButton() === 'quiet'",
    '[class.outlined]': "dialogButton() === 'outlined'",
    '[class.filled]': "dialogButton() === 'filled'",
    '[class.danger]': "dialogButton() === 'danger'",
    type: 'button',
  },
})
export class DialogButtonComponent {
  /** The weight. A bare `dialogButton` attribute is quiet. */
  readonly dialogButton = input<DialogButtonKind, DialogButtonKind | ''>('quiet', {
    transform: (kind) => kind || 'quiet',
  });
}
