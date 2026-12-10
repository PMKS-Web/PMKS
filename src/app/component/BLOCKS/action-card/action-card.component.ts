import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'action-card',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon],
  template: `
    <button type="button" [class.featured]="featured()" (click)="pressed.emit()">
      @if (preview()) {
        <span class="preview"><ng-content select="[actionPreview]" /></span>
      } @else if (icon()) {
        <mat-icon aria-hidden="true">{{ icon() }}</mat-icon>
      }
      <span class="copy">
        <span class="title">{{ label() }}</span>
        <span class="description">{{ description() }}</span>
        <ng-content />
      </span>
      @if (featured()) {
        <mat-icon aria-hidden="true">arrow_forward</mat-icon>
      }
    </button>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    button {
      display: flex;
      align-items: center;
      gap: 9px;
      width: 100%;
      height: 100%;
      min-height: 44px;
      padding: 8px 9px;
      border: 1px solid var(--border-divider);
      border-radius: var(--border-radius);
      background: var(--card-surface);
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: box-shadow 120ms ease-in-out;
    }

    button.featured {
      border-color: var(--brand-pale);
      background: var(--brand-wash);
    }

    button:hover,
    button:focus-visible {
      box-shadow: var(--card-shadow);
    }

    button:focus-visible {
      outline: 2px solid var(--brand);
      outline-offset: -2px;
    }

    .preview {
      position: relative;
      flex: 0 0 auto;
      width: 76px;
      aspect-ratio: 4 / 3;
      overflow: hidden;
      border-radius: 4px;
      background: var(--card-surface);
    }

    .preview > * {
      position: absolute;
      inset: 4px;
    }

    @media (prefers-reduced-motion: reduce) {
      button {
        transition: none;
      }
    }

    mat-icon {
      flex: 0 0 auto;
      color: var(--brand);
    }

    .copy {
      flex: 1 1 auto;
      min-width: 0;
    }

    .title,
    .description {
      display: block;
      font-size: 13px;
      line-height: 17px;
    }

    .title {
      font-weight: 500;
      color: var(--text-strong);
    }

    .featured .title {
      color: var(--brand);
    }

    .description {
      margin-top: 2px;
      color: var(--text-secondary);
    }
  `,
})
export class ActionCardComponent {
  readonly label = input.required<string>();
  readonly description = input.required<string>();
  readonly icon = input('');
  /** Show the projected `[actionPreview]` picture in place of the icon. */
  readonly preview = input(false);
  readonly featured = input(false);
  readonly pressed = output<void>();
}
