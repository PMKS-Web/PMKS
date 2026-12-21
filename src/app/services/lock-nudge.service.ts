import { Injectable, signal } from '@angular/core';

/**
 * A press on a locked field's padlock, passed to the Lock button that can
 * release it.
 *
 * The padlock in a field only says the value is held; the Lock that holds it
 * is the button in the panel's title bar. Pressing the padlock wiggles that
 * button, so the reader finds where the lock is undone without a banner
 * repeating it in words.
 */
@Injectable({ providedIn: 'root' })
export class LockNudgeService {
  private readonly count = signal(0);
  /** How many nudges there have been: a change is the signal to wiggle. */
  readonly nudges = this.count.asReadonly();

  nudge(): void {
    this.count.update((n) => n + 1);
  }
}
