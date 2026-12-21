import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';

export type PanelNoticeTone = 'info' | 'status' | 'warning' | 'success' | 'error';

/**
 * One unified callout grammar for inline notices inside a panel: informational
 * notes, state notices, cautions ("this was adjusted", "this could not be
 * fitted"), confirmations with an undo, and actionable validation errors share
 * the same gutter alignment, straight-edged left accent bar, icon baseline,
 * typography, and flush action slot.
 */
@Component({
  selector: 'app-panel-notice',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon],
  template: `
    <div
      class="panelNotice"
      [class]="'panelNotice panelNotice--' + tone()"
      [attr.role]="tone() === 'info' ? null : 'status'"
    >
      <div class="panelNotice__row">
        @if (icon(); as glyph) {
          <mat-icon class="panelNotice__icon">{{ glyph }}</mat-icon>
        }
        <div class="panelNotice__copy">
          @if (lead(); as title) {
            <strong class="panelNotice__lead">{{ title }}</strong
            >&#32;
          }
          <ng-content></ng-content>
        </div>
      </div>
      <div class="panelNotice__actions">
        <ng-content select="[noticeActions]"></ng-content>
      </div>
    </div>
  `,
  styleUrls: ['./panel-notice.component.scss'],
})
export class PanelNoticeComponent {
  readonly tone = input<PanelNoticeTone>('info');
  readonly icon = input<string | undefined>('info_outline');
  readonly lead = input<string | undefined>(undefined);
}
