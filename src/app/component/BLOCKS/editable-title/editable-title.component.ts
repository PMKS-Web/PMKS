import {
  ChangeDetectorRef,
  Component,
  ChangeDetectionStrategy,
  inject,
  input,
} from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActiveObjService } from 'src/app/services/active-obj.service';
import { MechanismService } from 'src/app/services/mechanism.service';
import { NotificationService } from '../../../services/notification.service';
import { LockNudgeService } from '../../../services/lock-nudge.service';
import { RealJoint } from '../../../model/joint';
import { Link } from '../../../model/link';
import { Force } from '../../../model/force';
import { NgTemplateOutlet } from '@angular/common';
import { MatFormField } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FocusOnShowDirective } from '../../../focus-on-show.directive';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { ShortcutTipDirective } from '../shortcut-tip/shortcut-tip.directive';
import { ViewportService } from '../../../services/viewport.service';

@Component({
  selector: 'editable-title-block',
  templateUrl: './editable-title.component.html',
  styleUrls: ['./editable-title.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ShortcutTipDirective,
    NgTemplateOutlet,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatInput,
    FocusOnShowDirective,
    MatButton,
    MatIcon,
    MatTooltip,
  ],
})
export class EditableTitleComponent {
  readonly deleteDisabled = input(false);
  private fb = inject(FormBuilder);
  private cdr = inject(ChangeDetectorRef);
  protected activeObjService = inject(ActiveObjService);
  protected viewport = inject(ViewportService);
  private mechanismService = inject(MechanismService);
  private notify = inject(NotificationService);
  private lockNudge = inject(LockNudgeService);
  /** Nudges from before this title was drawn are not this title's to answer. */
  private readonly nudgesSeen = this.lockNudge.nudges();

  /**
   * Which of two identical wiggles the Lock button wears, or none: a locked
   * field's padlock was pressed. Alternating the animation's name restarts it
   * on every press without a timer, and the count starts from this title's
   * own birth, so a panel opened later does not wiggle on arrival.
   */
  protected lockWiggle(): string {
    const presses = this.lockNudge.nudges() - this.nudgesSeen;
    if (presses <= 0) return '';
    return presses % 2 ? 'lockWiggleA' : 'lockWiggleB';
  }

  /** Shown instead of the object's own name — a cylinder displays its mounts. */
  readonly displayName = input<string>();
  readonly deleteAction = input.required<() => void>();

  /**
   * Off for a group, which has no one name to change.
   *
   * The rest of the row is the point: Lock and Delete mean the same thing to a
   * selection of eight joints as to one, and a reader who has learned where
   * they are should not have to learn again. So the group panel heads itself
   * with this same block rather than with buttons of its own that would have to
   * be kept looking alike by hand.
   */
  readonly renamable = input(true);

  /**
   * Rename something that is not the selected part: a whole machine, which
   * nothing selects when its panel shows. Given this, the field opens on
   * `renameFrom`, an empty name is allowed and clears the one there, the
   * names it must not repeat are `takenNames`, and the block offers no lock of
   * its own.
   */
  readonly renameTo = input<(name: string) => void>();
  readonly renameFrom = input<string>('');
  readonly takenNames = input<readonly string[]>([]);

  /**
   * A word for the trash can, for a row that has room for one.
   *
   * Icon-only is right when Rename and Lock are already taking the row: three
   * labels do not fit. With Rename gone the row has a gap, and a lone square
   * next to a button stretched across the rest of the width is a lopsided pair
   * -- so a group names its delete, and the two share the row evenly.
   */
  readonly deleteLabel = input<string>();

  /**
   * What the trash can says on hover, when "Delete" alone would understate it.
   *
   * A cylinder member's panel is the case: its trash can takes the whole part,
   * and an icon cannot say so. The visible word stays `deleteLabel`, because
   * this row has no space for a third one beside Rename and Lock.
   */
  readonly deleteHint = input<string>();
  /** Opt selected parts into title-row deletion. Whole mechanisms keep their separate action. */
  readonly phoneDeleteLabel = input<string>();
  /** Why Delete is disabled, shown on hover and focus when `deleteDisabled()` is true. */
  readonly deleteReason = input<string>();

  /**
   * A lock that is not one object's — a group's, where some members may be held
   * and others not. `'mixed'` shows the open padlock, because pressing it locks
   * the rest rather than unlocking the ones that are held.
   */
  readonly lockState = input<boolean | 'mixed'>();
  readonly lockDisabled = input(false);
  readonly toggleLockAction = input<() => void>();

  /** Compact single-row header mode used by the Edit panel (title + inline rename + lock & trash icons). */
  readonly headerMode = input<'classic' | 'compact'>('classic');

  protected editMode = false;

  protected newIDForm = this.fb.group({ newID: [''] });

  /**
   * Open the field on the name that is on screen, not the one on file.
   *
   * They are the same for almost every object, and not for a body whose id
   * holds a joint no reader can see: a bracket welded to a cylinder's barrel
   * mount is headed `Edit Link AD` and the field opened on `AA1D`, offering a
   * letter the drawing never shows as the name to edit. What is *stored* is
   * still whatever is typed here.
   */
  protected gotoEditMode() {
    const shown = this.renameTo()
      ? this.renameFrom()
      : (this.displayName() ?? this.activeObjService.getSelectedObj().name);
    this.newIDForm.controls['newID'].setValue(shown);
    this.editMode = true;
    this.cdr.detectChanges();
  }

  private hasValidNameCharacters(str: string): boolean {
    return /^[a-zA-Z0-9][a-zA-Z0-9 '’()_-]*$/.test(str);
  }

  // Check whether new id name is valid
  // Return empty string if valid, or error message if not
  private validateNewID(newID: string): string {
    // An empty name is no name: a machine goes back to `Mechanism 2`, and a
    // part to the name it is given automatically, its id -- which for a link is
    // its joints' letters, and follows them when a joint is added (#317).
    if (newID === '' && this.renameTo()) return '';

    // Display names may be descriptive phrases; IDs remain separate.
    if (newID !== '' && !this.hasValidNameCharacters(newID)) {
      return 'Use letters and numbers; spaces, hyphens, underscores, apostrophes, and parentheses are also allowed.';
    }

    // Names appear together in selections, graphs, and exported files. Treat
    // case as presentation rather than identity so `Crank` and `crank` cannot
    // silently describe two different objects in the same drawing.
    // Before the selection is asked for: a machine is renamed with nothing
    // selected, and asking then throws.
    if (this.renameTo()) {
      const normalized = newID.toLowerCase();
      return this.takenNames().some((name) => name.trim().toLowerCase() === normalized)
        ? `The name ${newID} is already in use. Use a unique name.`
        : '';
    }
    const active = this.activeObjService.getSelectedObj();
    // A part with no name is called by its id, so clearing a name has to find
    // the id free: otherwise joint A, renamed Pivot, could lend `A` to another
    // part and take it back when its own name is cleared.
    const shown = newID === '' ? String(active.id) : newID;
    const normalized = shown.toLowerCase();
    const taken = [
      ...this.mechanismService.joints,
      ...this.mechanismService.links,
      ...this.mechanismService.forces,
    ].some(
      (candidate) =>
        candidate !== active &&
        String(candidate.name || candidate.id)
          .trim()
          .toLowerCase() === normalized
    );
    if (taken) {
      return `The name ${shown} is already in use. Use a unique name.`;
    }

    return '';
  }

  protected saveNewID() {
    let newID = this.newIDForm.value.newID!.trim();

    // If the new ID is not valid, send error notif and do not update to new id
    let error = this.validateNewID(newID);
    if (error !== '') {
      this.notify.refusal('rename.invalid', error);
      return;
    }

    const renameTo = this.renameTo();
    if (renameTo) {
      this.editMode = false;
      if (newID !== this.renameFrom()) renameTo(newID);
      return;
    }

    let activeObj = this.activeObjService.getSelectedObj();
    this.editMode = false;
    // Against what is on screen as well as what is on file. The field opens on
    // the visible name, which for a body whose id holds a joint no reader can
    // see is not the stored one -- so Rename followed by Save with nothing
    // typed would have written that visible name down as a real name, turning
    // a no-op into an edit with an undo entry behind it.
    // The id is the automatic name, so typing it is the same as clearing the
    // name: written down, `AB` would stay `AB` after a tracer point made the
    // link `ABE`, and the next trip through the URL would forget it anyway.
    const own = newID === activeObj.id ? '' : newID;
    const unchanged =
      activeObj.name === newID ||
      (this.displayName() ?? activeObj.name) === newID ||
      (own === '' && activeObj.name === activeObj.id);
    if (unchanged) {
      // Nothing a reader sees changes, so nothing is saved -- but an id that
      // was written down as a name is let go of, or it would outlive the id.
      if (own === '') activeObj.name = '';
      return;
    }
    activeObj.name = own;
    // A name is carried in the URL like everything else, so a rename is an edit
    // and belongs in the history. Without this it was the one change to the
    // drawing that Undo could not take back.
    this.mechanismService.updateMechanism(true);
  }

  protected exitEditModeWithoutSaving() {
    this.editMode = false;
  }

  /**
   * What the Lock button acts on — the selected object, when it is a kind
   * that can be locked. Self-serve rather than an input, like the rename:
   * every panel this block heads is about the selected object anyway.
   */
  private lockTarget(): RealJoint | Link | Force | undefined {
    if (this.renameTo()) return undefined;
    // `getSelectedObj` throws for anything that is not a part, and the
    // background image's panel wears this header too.
    const type = this.activeObjService.objType;
    if (type !== 'Joint' && type !== 'Link' && type !== 'Force' && type !== 'MultiSelection') {
      return undefined;
    }
    const obj = this.activeObjService.getSelectedObj();
    if (obj instanceof RealJoint || obj instanceof Link || obj instanceof Force) return obj;
    return undefined;
  }

  /** Whether there is a lock to show at all, from either source. */
  protected showsLock(): boolean {
    return this.toggleLockAction() !== undefined || this.lockTarget() !== undefined;
  }

  protected isLocked(): boolean {
    const given = this.lockState();
    if (given !== undefined) return given === true;
    const target = this.lockTarget();
    return target !== undefined && this.mechanismService.isLockedTarget(target);
  }

  protected toggleLock() {
    if (this.lockDisabled()) return;
    const given = this.toggleLockAction();
    if (given) {
      given();
      return;
    }
    const target = this.lockTarget();
    if (target) this.mechanismService.toggleLock(target);
  }
}
