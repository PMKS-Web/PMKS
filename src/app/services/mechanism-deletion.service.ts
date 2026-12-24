import { Injectable, inject } from '@angular/core';
import { merge, take } from 'rxjs';
import { mechanismLabel } from '../model/mechanism/mechanism-name';
import { EditPermissionService } from './edit-permission.service';
import { MechanismService } from './mechanism.service';
import { NotificationService } from './notification.service';
import { SaveHistoryService } from './save-history.service';

const MESSAGE_ID = 'mechanism.deleted';

/** Long enough to be startled, read the sentence, and still reach its Undo. */
const OFFER_MS = 10_000;

/**
 * Deleting a whole mechanism, with the way back offered on the spot (#450).
 *
 * The act itself is `MechanismService.deleteMechanism`, one undo entry however
 * many joints it takes. This adds the message, because the row that does it
 * sits one line under Delete Joint and a new reader who presses the wrong one
 * does not know that it can be undone. Both doors to the act come through
 * here, so neither can take a mechanism away without saying so.
 */
@Injectable({ providedIn: 'root' })
export class MechanismDeletionService {
  private readonly mechanism = inject(MechanismService);
  private readonly history = inject(SaveHistoryService);
  private readonly notify = inject(NotificationService);
  private readonly permission = inject(EditPermissionService);

  delete(index: number): void {
    const partition = this.mechanism.partitions[index];
    if (!partition) return;
    // Read first: the partition list is rebuilt, and renumbered, by the delete.
    const name = mechanismLabel(partition, index);
    const joints = this.mechanism.visibleJoints(partition.ownJoints).length;

    const before = this.history.currentEntry();
    this.mechanism.deleteMechanism(index);
    const after = this.history.currentEntry();
    const edit = before !== undefined && after !== undefined ? { before, after } : undefined;

    // Undo takes back the newest edit, so the offer stands only while this
    // delete is that edit. Another edit, or an Undo made elsewhere, ends it for
    // good: redoing the delete does not bring the offer back.
    let standing = true;
    merge(this.history.saved, this.history.restored)
      .pipe(take(1))
      .subscribe(() => {
        standing = false;
        this.notify.dismissId(MESSAGE_ID);
      });

    this.notify.news(
      MESSAGE_ID,
      `Deleted ${name} and its ${joints} ${joints === 1 ? 'joint' : 'joints'}.`,
      {
        // A second mechanism deleted straight after the first says so too.
        cooldownMs: 0,
        durationMs: OFFER_MS,
        actions: [
          { label: 'Undo', shortcut: 'history.undo', run: () => standing && this.undo(edit) },
        ],
      }
    );
  }

  private undo(edit?: { before: number; after: number }): void {
    const refusal = this.permission.refusal('history');
    if (refusal) {
      this.notify.refusal('mechanism.undo-refused', refusal.long);
      return;
    }
    this.history.replayEdit('undo', edit);
  }
}
