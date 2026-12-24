import type { MatDialog, MatDialogRef } from '@angular/material/dialog';
import type { BackgroundImageService } from '../../../services/background-image.service';
import type { NotificationService } from '../../../services/notification.service';
import type { TemplatesComponent } from './templates.component';

/**
 * Load the mechanism library dialog on demand and open it.
 *
 * The catalog, its 50+ kB of linkage payloads, and Suggest a Mechanism are only
 * needed when someone opens the library, so callers reach them through this
 * dynamic import rather than bundling them into the initial load.
 */
export async function openTemplatesDialog(
  dialog: MatDialog,
  notify?: NotificationService
): Promise<MatDialogRef<TemplatesComponent> | undefined> {
  try {
    const { TemplatesComponent } = await import('./templates.component');
    return TemplatesComponent.openIn(dialog);
  } catch (err) {
    console.error('Failed to load Mechanism Library chunk:', err);
    notify?.refusal(
      'library.load-failed',
      'Could not load the Mechanism Library. Check your connection and try again.'
    );
    return undefined;
  }
}

/**
 * Place a template's backdrop image when a new-tab URL asked for one (`#backdrop=...`).
 *
 * Kept out of the eager graph because ordinary visits never carry a backdrop fragment.
 */
export async function placeTemplateBackdropIfRequested(
  id: string | null,
  bgImage: BackgroundImageService
): Promise<void> {
  if (!id) return;
  const { backdropOfCard, placeTemplateBackdrop } = await import('./template-catalog');
  const backdrop = backdropOfCard(id);
  if (backdrop) await placeTemplateBackdrop(bgImage, backdrop);
}
