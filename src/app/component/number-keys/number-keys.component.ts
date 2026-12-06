import { ChangeDetectionStrategy, Component, OnDestroy, inject, signal } from '@angular/core';
import { ViewportService } from '../../services/viewport.service';
import { flipSign } from './flip-sign';

/** The fields this row serves: every number field asks for the decimal pad. */
const NUMBER_FIELD = 'input[inputmode="decimal"]';

/** The row's height, published so the sheet can stand on it. */
const ROW_PX = 44;

/**
 * The keys a phone's number pad leaves out, on a row above it (#396).
 *
 * A number field asks for the decimal pad, which is the right keyboard for a
 * length or a mass and the wrong one for a coordinate: on an iPhone it has no
 * minus. So while a number field has focus on a touch phone, this row stands
 * on the keyboard with a sign key, and Done to finish the field the way Enter
 * does on a desk. The keys never take focus, so the field keeps its keyboard.
 */
@Component({
  selector: 'app-number-keys',
  templateUrl: './number-keys.component.html',
  styleUrls: ['./number-keys.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NumberKeysComponent implements OnDestroy {
  private readonly viewport = inject(ViewportService);
  protected readonly field = signal<HTMLInputElement | undefined>(undefined);

  constructor() {
    document.addEventListener('focusin', this.onFocus);
    document.addEventListener('focusout', this.onBlur);
  }

  ngOnDestroy(): void {
    document.removeEventListener('focusin', this.onFocus);
    document.removeEventListener('focusout', this.onBlur);
    this.publish(undefined);
  }

  /** Turn the number over, as typing or deleting a leading minus would. */
  protected flip(): void {
    const field = this.field();
    if (!field) return;
    field.value = flipSign(field.value);
    // Through the same event typing sends, so the form hears it as typing.
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Finish the field, as Enter does: it commits on blur. */
  protected done(): void {
    this.field()?.blur();
  }

  /** A key pressed keeps the focus where it was, and the keyboard with it. */
  protected hold(event: Event): void {
    event.preventDefault();
  }

  private readonly onFocus = (event: FocusEvent): void => {
    const target = event.target as HTMLElement | null;
    const serves = this.viewport.isPhone() && this.viewport.isTouch();
    this.show(serves && target?.matches(NUMBER_FIELD) ? (target as HTMLInputElement) : undefined);
  };

  private readonly onBlur = (event: FocusEvent): void => {
    // Straight to another number field: the row stays, for that one.
    const next = event.relatedTarget as HTMLElement | null;
    if (next?.matches(NUMBER_FIELD)) return;
    this.show(undefined);
  };

  private show(field: HTMLInputElement | undefined): void {
    // Nothing to say, which off a phone is always: a focused field removed by
    // a re-render blurs *during* that render, where a signal may not be written.
    if (field === this.field()) return;
    // And when there is, after the render that may have caused it.
    queueMicrotask(() => this.publish(field));
  }

  private publish(field: HTMLInputElement | undefined): void {
    this.field.set(field);
    const root = document.documentElement.style;
    if (field) root.setProperty('--keys-height', `${ROW_PX}px`);
    else root.removeProperty('--keys-height');
  }
}
