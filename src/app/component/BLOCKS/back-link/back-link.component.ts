import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'back-link',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon],
  template: `
    <button class="backLink" type="button" (click)="pressed.emit()">
      <mat-icon aria-hidden="true">arrow_back</mat-icon>
      <ng-content />
    </button>
  `,
  styles: `
    button {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: -2px;
      padding: 2px;
      border: 0;
      background: none;
      color: var(--brand);
      font: inherit;
      font-size: 13px;
      cursor: pointer;
    }

    button:hover {
      text-decoration: underline;
    }

    button:focus-visible {
      outline: 2px solid var(--brand);
      outline-offset: 2px;
    }

    mat-icon {
      width: 16px;
      height: 16px;
      font-size: 16px;
      line-height: 16px;
    }
  `,
})
export class BackLinkComponent {
  readonly pressed = output<void>();
}
