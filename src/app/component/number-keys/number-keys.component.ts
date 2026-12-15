import { Component, Directive, ElementRef, ViewContainerRef, inject } from '@angular/core';
import { ViewportService } from '../../services/viewport.service';
import { flipSign } from './flip-sign';

/** A sibling of the focused input, so the keyboard, sheet and scrollport move them together. */
@Component({
  selector: 'app-number-keys',
  templateUrl: './number-keys.component.html',
  styleUrls: ['./number-keys.component.scss'],
})
export class NumberKeysComponent {
  field!: HTMLInputElement;
  inset = 0;

  protected flip(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.field.value = flipSign(this.field.value);
    this.field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  protected hold(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
  }
}

/** iOS decimal pads have no minus key. Leave unsigned fields and desktop inputs alone. */
@Directive({
  selector: 'input[inputmode="decimal"]',
  host: { '(focus)': 'show()', '(blur)': 'hide()' },
})
export class SignKeyDirective {
  private readonly field = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;
  private readonly container = inject(ViewContainerRef);
  private readonly viewport = inject(ViewportService);
  private previousStyle?: Pick<CSSStyleDeclaration, 'paddingRight' | 'boxSizing'>;

  protected show(): void {
    const field = this.field;
    if (!this.viewport.isTouch() || field.hasAttribute('data-unsigned') || this.container.length)
      return;
    // The infix already excludes Material suffixes. Hold fields reserve extra
    // padding for a padlock laid over the input, including the word Fixed.
    const inset = parseFloat(getComputedStyle(field).paddingRight) || 0;
    const key = this.container.createComponent(NumberKeysComponent).instance;
    key.field = field;
    key.inset = inset;
    // Material defaults to content-box. Reserve the key's width inside the
    // input so long numbers scroll before they reach the key.
    const { paddingRight, boxSizing } = field.style;
    this.previousStyle = { paddingRight, boxSizing };
    field.style.boxSizing = 'border-box';
    field.style.paddingRight = inset + 38 + 'px';
  }

  protected hide(): void {
    if (!this.previousStyle) return;
    this.container.clear();
    Object.assign(this.field.style, this.previousStyle);
    this.previousStyle = undefined;
  }
}
