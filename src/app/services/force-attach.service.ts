import { Injectable, inject, signal } from '@angular/core';
import { linkCarryingForceAt } from '../model/force-on-joint';
import { Force } from '../model/force';
import { RealJoint } from '../model/joint';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { ActiveObjService } from './active-obj.service';
import { EditPermissionService } from './edit-permission.service';
import { MechanismService } from './mechanism.service';

/**
 * Attaching a force, and what happens to the reader's selection when one lands.
 *
 * The Edit panel's buttons, the joint menu's row and the canvas's aiming
 * gesture all end here, so a new force is always selected with its magnitude
 * ready to type.
 */
@Injectable({ providedIn: 'root' })
export class ForceAttachService {
  private readonly mechanism = inject(MechanismService);
  private readonly active = inject(ActiveObjService);
  private readonly permission = inject(EditPermissionService);
  private readonly tabs = inject(SelectedTabService);

  /** The new force whose magnitude field should take focus. The Edit panel clears it. */
  readonly awaitingMagnitude = signal<Force | undefined>(undefined);

  /** Attach a force at `joint`, on the one link it belongs to. */
  atJoint(joint: RealJoint): void {
    const link = linkCarryingForceAt(joint);
    if (!link || this.permission.forceAtJointRefusal(joint)) return;
    this.present(this.mechanism.createForceAt(joint, link));
  }

  /** Attach a force at the selected link's center of mass. */
  atCenterOfMass(): void {
    this.present(this.mechanism.createForceAtCOM());
  }

  /**
   * Select a new force and ask for its magnitude.
   *
   * Edit mode only: an analysis mode has no fields for a force, and moving the
   * selection there would take away the graphs being read.
   *
   * `on release` is for a force made by a press on the canvas. The rest of that
   * press moves focus to the canvas and settles the selection, so this waits
   * until it is over.
   */
  present(force: Force | undefined, when: 'now' | 'on release' = 'now'): void {
    if (!force || this.tabs.getCurrentTab() !== TabID.EDIT) return;
    if (when === 'on release') {
      const over = () => {
        window.removeEventListener('pointerup', over);
        window.removeEventListener('pointercancel', over);
        setTimeout(() => this.present(force));
      };
      window.addEventListener('pointerup', over);
      window.addEventListener('pointercancel', over);
      return;
    }
    if (!this.mechanism.forces.includes(force)) return;
    this.active.updateSelectedObj(force);
    this.awaitingMagnitude.set(force);
  }
}
