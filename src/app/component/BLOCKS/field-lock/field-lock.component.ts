import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MatTooltip } from '@angular/material/tooltip';
import { LockNudgeService } from '../../../services/lock-nudge.service';

/** The closed padlock, in a 24-unit box: the glyph a Fixed value wears too. */
const LOCK_PATH =
  'M7 10V7a5 5 0 0 1 10 0v3h2.5v11h-15V10H7Zm2 0h6V7a3 3 0 0 0-6 0v3ZM6.5 12v7h11v-7h-11Z';

/**
 * The blue padlock inside a field a Lock holds: Joint Position, a slider's
 * angle and *Starts at*, a locked bar's Length and Angle, a force's direction.
 *
 * It says only that the value is held, with no word beside it, and stands in
 * for the strip that used to say "Locked in place" under the title. Pressing
 * it wiggles the title bar's Lock button, which is the one control that
 * releases the lock.
 *
 * `heldBy` is for a value another part's Lock holds -- a Distance to Joints row
 * whose far joint is locked. That Lock is not on this panel, so the padlock
 * names the part instead of pointing at a button that would not release it.
 */
@Component({
  selector: 'field-lock',
  templateUrl: './field-lock.component.html',
  styleUrls: ['./field-lock.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatTooltip],
})
export class FieldLockComponent {
  /** The part whose Lock holds this value, when it is not the selected one. */
  readonly heldBy = input<string | undefined>(undefined);

  private readonly lockNudge = inject(LockNudgeService);
  protected readonly lockPath = LOCK_PATH;

  protected readonly label = computed(() => {
    const other = this.heldBy();
    return other
      ? `${other} is locked in place.`
      : // One line: a tooltip that wraps keeps its full width, so a two-line
        // one stood with a column of empty card down its right-hand side.
        'Locked. Unlock it with the Lock above.';
  });

  protected press(event: Event): void {
    event.stopPropagation();
    if (!this.heldBy()) this.lockNudge.nudge();
  }
}
