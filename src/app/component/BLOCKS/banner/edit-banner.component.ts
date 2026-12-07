import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { EditRefusal } from '../../../model/edit-permission';
import { EditPermissionService } from '../../../services/edit-permission.service';
import { MechanismService } from '../../../services/mechanism.service';
import { SettingsService } from '../../../services/settings.service';
import { SelectedTabService, TabID } from '../../../selected-tab.service';
import { ButtonComponent } from '../button/button.component';
import { ShortcutTipDirective } from '../shortcut-tip/shortcut-tip.directive';

/**
 * Why the panel below cannot be typed into, attached to the card it is about.
 */
@Component({
  selector: 'app-edit-banner',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon, ButtonComponent, ShortcutTipDirective],
  template: `
    @if (banner(); as why) {
      <div class="editBanner" role="status">
        <div class="editBanner__row">
          <mat-icon class="bannerGlyph">{{ why.glyph }}</mat-icon>
          <span class="bannerText">
            {{ why.lead }}
            @if (why.action) {
              {{ why.action }}{{ tailOf(why) }}
            }
          </span>
        </div>
        @if (why.action) {
          <!-- Return to Start does what R does, so its tip says so. -->
          <button-block
            class="bannerAction"
            [icon]="why.actionKind === 'toEdit' ? 'edit' : 'first_page'"
            [appShortcutTip]="why.actionKind === 'toEdit' ? '' : 'Return to start pose'"
            [shortcutTipFor]="why.actionKind === 'toEdit' ? undefined : 'playback.stop'"
            (pressed)="take(why)"
          >
            {{ why.actionKind === 'toEdit' ? 'Switch to Edit' : 'Return to Start' }}
          </button-block>
        }
      </div>
    }
  `,
  styleUrls: ['./edit-banner.component.scss'],
})
export class EditBannerComponent {
  private permission = inject(EditPermissionService);
  private mechanism = inject(MechanismService);
  private settings = inject(SettingsService);
  private tabs = inject(SelectedTabService);

  /** A refusal to state instead of the one this component would ask for. */
  readonly refusal = input<EditRefusal | null>(null);

  protected banner(): EditRefusal | null {
    const why = this.refusal() ?? this.permission.editingBanner();
    return why?.banner ?? why;
  }

  protected tailOf(why: EditRefusal): string {
    const tail = why.tail ?? '';
    return /^[.,;:!?]/.test(tail) ? tail : ` ${tail}`;
  }

  protected take(why: EditRefusal): void {
    if (why.actionKind === 'toEdit') {
      this.tabs.setTab(TabID.EDIT);
      return;
    }
    this.mechanism.pauseInPlace();
    this.settings.animating.next(false);
    this.mechanism.easeToStart();
  }
}
