import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { SvgGridService } from '../../../services/svg-grid.service';
import { PILL_LEAD, PILL_PAD, pillWidthPx } from './pill-width';

/**
 * What a pill is saying, which is the one thing that changes its look.
 *
 * - `readout`: a value or a state, read and left alone -- a dimension, a held
 *   length, Fixed, which position this is.
 * - `consequence`: what letting go or clicking is about to do -- Moves, the
 *   slot hint, the start-pose warning. Brand indigo, the strongest thing on
 *   the drawing, because it is about the gesture in the reader's hand.
 * - `selected`: the item the reader has chosen, in the canvas's selection yellow.
 */
export type CanvasPillTone = 'readout' | 'consequence' | 'selected';

/** The padlock a held value wears, in a 24-unit box. */
const LOCK_PATH = 'M7 10V7a5 5 0 0 1 10 0v3h2.5v11h-15V10H7Zm2 0h6V7a3 3 0 0 0-6 0v3Z';

/**
 * A pill floating on the drawing: one height, one radius, one font, sized in
 * screen pixels so it reads the same at any zoom.
 *
 * Seven pills used to be drawn by hand -- dimensions, held values, Fixed and
 * Moves, the slot hint, the start-pose warning, the synthesis positions -- each
 * with its own height, padding, border and color, and one with a width typed
 * in. They said three kinds of thing, so there are three tones and nothing
 * else to choose.
 *
 * **The host is the group.** It is placed by whoever draws it, usually with
 * `upright`, and keeps whatever class or data attribute names it: this draws
 * the body, the optional lead (a padlock, or a position's number) and the words.
 * `align` says whether the anchor is the pill's middle or its left end.
 */
@Component({
  selector: 'g[canvasPill]',
  templateUrl: './canvas-pill.component.html',
  styleUrls: ['./canvas-pill.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'canvasPill', '[attr.data-tone]': 'tone()' },
})
export class CanvasPillComponent {
  readonly label = input.required<string>();
  readonly tone = input<CanvasPillTone>('readout');
  /** A padlock before the words: the value is held. */
  readonly locked = input(false);
  /** A number in a disc before the words: which position this is. */
  readonly badge = input<number | undefined>(undefined);
  readonly align = input<'center' | 'start'>('center');

  private readonly grid = inject(SvgGridService);
  protected readonly lockPath = LOCK_PATH;

  /** A screen-pixel length in the drawing's units at the current zoom. */
  protected px(value: number): number {
    return this.grid.scaleWithZoom(value);
  }

  protected get hasLead(): boolean {
    return this.locked() || this.badge() !== undefined;
  }

  protected get width(): number {
    return this.px(pillWidthPx(this.label(), this.hasLead));
  }

  /** The pill's left end, from the anchor. */
  protected get left(): number {
    return this.align() === 'start' ? 0 : -this.width / 2;
  }

  protected get textX(): number {
    return this.left + this.px(PILL_PAD + (this.hasLead ? PILL_LEAD : 0));
  }

  protected get lockTransform(): string {
    return `translate(${this.left + this.px(7)} ${-this.px(7)}) scale(${this.px(0.58)})`;
  }
}
