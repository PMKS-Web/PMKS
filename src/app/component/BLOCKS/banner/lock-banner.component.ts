import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { ActiveObjService } from '../../../services/active-obj.service';
import { GridUtilsService } from '../../../services/grid-utils.service';
import { MechanismService } from '../../../services/mechanism.service';
import { ButtonComponent } from '../button/button.component';

@Component({
  selector: 'app-lock-banner',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon, ButtonComponent],
  template: `
    @if (lockedInPlace()) {
      <div class="editBanner" role="status" data-lock-banner>
        <div class="editBanner__row">
          <mat-icon class="bannerGlyph">lock</mat-icon>
          <span class="bannerText">Locked in place. Unlock to move it or change its size.</span>
        </div>
        <button-block class="bannerAction" icon="lock_open" (pressed)="unlock()"
          >Unlock</button-block
        >
      </div>
    }
  `,
  styleUrls: ['./edit-banner.component.scss'],
})
export class LockBannerComponent {
  private active = inject(ActiveObjService);
  private gridUtils = inject(GridUtilsService);
  private mechanism = inject(MechanismService);

  protected lockedInPlace(): boolean {
    if (this.active.objType !== 'Link' || !this.active.selectedLink) return false;
    const frozen = this.gridUtils.frozenJointIds();
    const joints = this.active.selectedLink.joints;
    return joints.length > 0 && joints.every((joint) => frozen.has(joint.id));
  }

  protected unlock(): void {
    this.mechanism.toggleLock(this.active.selectedLink);
  }
}
