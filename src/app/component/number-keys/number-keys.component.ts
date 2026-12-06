import {
  ChangeDetectionStrategy,
  Component,
  NgZone,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { ViewportService } from '../../services/viewport.service';
import { flipSign } from './flip-sign';

/** The fields this key serves: every number field asks for the decimal pad. */
const NUMBER_FIELD = 'input[inputmode="decimal"]';

/** The key's width, and the room the field gives its text up for it. */
const KEY_PX = 36;

/** How far the key stands in from the field's end. */
const KEY_INSET_PX = 4;

/** Where the key is drawn, in the window's pixels. */
interface KeySpot {
  left: number;
  top: number;
  height: number;
}

/**
 * The minus a phone's number pad leaves out, inside the field it is for (#396).
 *
 * A number field asks for the decimal pad, which is the right keyboard for a
 * length or a mass and the wrong one for a coordinate: on an iPhone it has no
 * minus. So while a number field has focus on a touch phone, a sign key sits at
 * the field's end. It is in the field rather than on a row above the keyboard,
 * because Safari already stands its own address bar and a row of field keys
 * (with a Done) there, and a third row was a stack between the reader's thumb
 * and the number. Finishing is that Done, or the pad's own key elsewhere. The
 * key never takes focus, so the field keeps its keyboard.
 */
@Component({
  selector: 'app-number-keys',
  templateUrl: './number-keys.component.html',
  styleUrls: ['./number-keys.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NumberKeysComponent implements OnDestroy {
  private readonly viewport = inject(ViewportService);
  private readonly zone = inject(NgZone);
  protected readonly field = signal<HTMLInputElement | undefined>(undefined);
  protected readonly spot = signal<KeySpot | undefined>(undefined);
  protected readonly keyPx = KEY_PX;
  private frame?: number;
  /** The field as the reader sees it: its outlined box, not the bare input. */
  private box?: HTMLElement;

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
    // Straight to another number field: the key moves to that one.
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
    this.box?.style.removeProperty('padding-right');
    this.field.set(field);
    this.box = field ? boxOf(field) : undefined;
    if (this.box) {
      // The text gives up the key's room, so a long number never runs under it.
      this.box.style.setProperty('padding-right', `${KEY_PX + KEY_INSET_PX}px`);
      this.follow();
    } else {
      this.spot.set(undefined);
      if (this.frame !== undefined) cancelAnimationFrame(this.frame);
      this.frame = undefined;
    }
  }

  /**
   * Keep the key on its field. The card it is in slides up for the keyboard
   * and scrolls the field into view, so the field moves for a while after it
   * takes focus; asked once a frame while it has focus, and only then, and
   * outside the zone: the signal redraws the key, not the whole app.
   */
  private follow(): void {
    if (this.frame !== undefined) return;
    this.zone.runOutsideAngular(() => this.track());
  }

  private track(): void {
    const tick = (): void => {
      if (!this.box) {
        this.frame = undefined;
        return;
      }
      const box = this.box.getBoundingClientRect();
      const next = {
        left: Math.round(box.right - KEY_PX - KEY_INSET_PX),
        top: Math.round(box.top),
        height: Math.round(box.height),
      };
      const now = this.spot();
      if (!now || now.left !== next.left || now.top !== next.top || now.height !== next.height) {
        this.spot.set(next);
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
}

/**
 * The outlined box a field is drawn in. A form field's input is laid out
 * inside a wrapper that carries the border and the fill, and is not always as
 * wide as it; the key belongs inside what the reader sees.
 */
function boxOf(field: HTMLInputElement): HTMLElement {
  for (let el: HTMLElement | null = field, i = 0; el && i < 5; el = el.parentElement, i++) {
    if (parseFloat(getComputedStyle(el).borderRightWidth) > 0) return el;
  }
  return field;
}
