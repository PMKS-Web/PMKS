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

/** The fields this key serves: signed decimal fields that ask for the decimal pad. */
const NUMBER_FIELD = 'input[inputmode="decimal"]:not([data-unsigned])';

/** The key's width, and the room the field gives its text up for it. */
const KEY_PX = 36;

/** How far the key stands in from the field's end (or from a trailing overlay). */
const KEY_INSET_PX = 4;

/** Minimum room kept for the number to the left of the key. */
const MIN_TEXT_PX = 24;

/** Where the key is drawn, in the window's pixels. */
interface KeySpot {
  left: number;
  top: number;
  height: number;
  /** True when a control (such as the Fixed padlock) sits to the key's right. */
  boundedRight: boolean;
}

/**
 * The minus a phone's number pad leaves out, inside the field it is for (#396).
 *
 * A number field asks for the decimal pad, which is the right keyboard for a
 * length or a mass and the wrong one for a coordinate: on an iPhone it has no
 * minus. So while a signed number field has focus on a touch phone, a sign key
 * sits inside the field's end — clear of any trailing Fixed padlock or lock
 * mark — and hides if the field scrolls out of view. Finishing is Safari's own
 * Done, or the pad's key elsewhere. The key never takes focus, so the field
 * keeps its keyboard.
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
  /** Element whose inline padding-right we reserved for the key. */
  private paddedEl?: HTMLElement;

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
  protected flip(event: Event): void {
    event.stopPropagation();
    const field = this.field();
    if (!field) return;
    field.value = flipSign(field.value);
    // Through the same event typing sends, so the form hears it as typing.
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** A key pressed keeps the focus where it was, and the keyboard with it. */
  protected hold(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
  }

  private readonly onFocus = (event: FocusEvent): void => {
    const target = event.target as HTMLElement | null;
    const serves = this.viewport.isPhone() && this.viewport.isTouch();
    this.show(serves && target?.matches(NUMBER_FIELD) ? (target as HTMLInputElement) : undefined);
  };

  private readonly onBlur = (event: FocusEvent): void => {
    // Straight to another signed number field: the key moves to that one.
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

  private clearPadding(): void {
    this.paddedEl?.style.removeProperty('padding-right');
    this.paddedEl = undefined;
  }

  private reservePadding(el: HTMLElement, px: number): void {
    if (this.paddedEl && this.paddedEl !== el) {
      this.paddedEl.style.removeProperty('padding-right');
    }
    this.paddedEl = el;
    const value = `${Math.ceil(px)}px`;
    if (el.style.paddingRight !== value) {
      el.style.setProperty('padding-right', value);
    }
  }

  private publish(field: HTMLInputElement | undefined): void {
    this.clearPadding();
    this.field.set(field);
    this.box = field ? boxOf(field) : undefined;
    if (this.box && field) {
      this.syncSpot();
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
      this.syncSpot();
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private syncSpot(): void {
    const field = this.field();
    const box = this.box;
    if (!field || !box) return;

    const rect = box.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      if (this.spot() !== undefined) this.spot.set(undefined);
      return;
    }

    const obstacleLeft = trailingOverlayLeft(box, rect);
    const boundedRight = obstacleLeft !== undefined;
    const rightEdge = boundedRight ? obstacleLeft - KEY_INSET_PX : rect.right - KEY_INSET_PX;
    const left = Math.round(rightEdge - KEY_PX);

    // Reserve text room so numbers never collide with the sign key or padlock.
    if (boundedRight) {
      const trailingPx = Math.max(0, rect.right - obstacleLeft);
      this.reservePadding(field, trailingPx + KEY_INSET_PX + KEY_PX + 4);
    } else {
      this.reservePadding(box, KEY_PX + KEY_INSET_PX);
    }

    if (left < rect.left + MIN_TEXT_PX || !isBoxVisible(box, rect)) {
      if (this.spot() !== undefined) this.spot.set(undefined);
      return;
    }

    const next: KeySpot = {
      left,
      top: Math.round(rect.top + 1),
      height: Math.round(Math.max(0, rect.height - 2)),
      boundedRight,
    };
    const now = this.spot();
    if (
      !now ||
      now.left !== next.left ||
      now.top !== next.top ||
      now.height !== next.height ||
      now.boundedRight !== next.boundedRight
    ) {
      this.spot.set(next);
    }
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

/**
 * Left edge of any control laid absolutely over the field's right end (such as
 * hold-field's Fixed padlock or lock mark), so the sign key sits beside it
 * rather than covering its tap target.
 */
function trailingOverlayLeft(box: HTMLElement, boxRect: DOMRect): number | undefined {
  const well = box.closest('.well');
  if (!well) return undefined;
  let minLeft: number | undefined;
  for (const el of well.querySelectorAll<HTMLElement>('.padlock, .lockMark')) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.left < boxRect.right && r.right > boxRect.left) {
      minLeft = minLeft === undefined ? r.left : Math.min(minLeft, r.left);
    }
  }
  return minLeft;
}

/**
 * True while the box has not scrolled outside its enclosing scroll container
 * or under a sticky header inside that container.
 */
function isBoxVisible(box: HTMLElement, rect: DOMRect): boolean {
  let clipTop = 0;
  let clipBottom = window.innerHeight;
  let clipLeft = 0;
  let clipRight = window.innerWidth;

  for (let el = box.parentElement; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    const clipsY =
      style.overflowY === 'auto' ||
      style.overflowY === 'scroll' ||
      style.overflowY === 'hidden' ||
      style.overflowY === 'clip';
    const clipsX =
      style.overflowX === 'auto' ||
      style.overflowX === 'scroll' ||
      style.overflowX === 'hidden' ||
      style.overflowX === 'clip';
    if (!clipsY && !clipsX) continue;
    const r = el.getBoundingClientRect();
    if (clipsY) {
      clipTop = Math.max(clipTop, r.top);
      clipBottom = Math.min(clipBottom, r.bottom);
      // Sticky headers inside a scrollport sit over scrolled fields.
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        for (const sticky of el.querySelectorAll<HTMLElement>(
          '.sticky, .sheetHead, .analysisHead, .analysisTabs, .panelHead, .work__head, .setupHead'
        )) {
          if (sticky.contains(box)) continue;
          if (getComputedStyle(sticky).position !== 'sticky') continue;
          const sr = sticky.getBoundingClientRect();
          if (sr.height > 0 && sr.top <= r.top + 64) {
            clipTop = Math.max(clipTop, sr.bottom);
          }
        }
      }
    }
    if (clipsX) {
      clipLeft = Math.max(clipLeft, r.left);
      clipRight = Math.min(clipRight, r.right);
    }
  }

  return (
    rect.top >= clipTop - 1 &&
    rect.bottom <= clipBottom + 1 &&
    rect.left >= clipLeft - 1 &&
    rect.right <= clipRight + 1
  );
}
