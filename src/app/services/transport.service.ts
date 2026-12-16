import { TutorialService } from './tutorial.service';
import { SvgGridService } from './svg-grid.service';
import { ViewportService } from './viewport.service';
import { Injectable, inject } from '@angular/core';
import { MechanismService } from './mechanism.service';
import { SettingsService } from './settings.service';
import { LoadingService } from './loading.service';
import { AnalyticsService } from './analytics.service';
import { EditPermissionService } from './edit-permission.service';

/**
 * Play and pause, wherever the button for them is.
 *
 * The playback bar's transport and, on a phone, the Play in the Edit panel's
 * title row (#396) are the same control in two places, so they share one
 * answer to what pressing it does.
 */
@Injectable({ providedIn: 'root' })
export class TransportService {
  private viewport = inject(ViewportService);
  private grid = inject(SvgGridService, { optional: true });
  private mechanism = inject(MechanismService);
  private settings = inject(SettingsService);
  private loading = inject(LoadingService);
  private analytics = inject(AnalyticsService);
  private permission = inject(EditPermissionService);

  get playing(): boolean {
    return this.mechanism.isPlaying;
  }

  /**
   * A deferred drawing counts as playable. Its motion has not been worked out,
   * but pressing Play is exactly the request that works it out.
   */
  get canPlay(): boolean {
    return this.mechanism.oneValidMechanismExists() || this.mechanism.solvingIsDeferred;
  }

  /** Why Play is grayed, in the transport's own words. */
  get refusal(): string {
    return (
      this.permission.transportHint() ??
      this.permission.refusal('transport')?.long ??
      'Add a valid mechanism with an input to animate.'
    );
  }

  private tutorial = inject(TutorialService);

  togglePlay(): void {
    // Any transport action is the reader moving on from the news that the
    // start moved, so the row stops carrying it.
    this.mechanism.clearStartMoved();
    if (!this.canPlay) return;
    // A drawing large enough to have had its solve deferred has no cycle to
    // play yet. Pressing Play is the request for one, and it takes the thread
    // for seconds -- so it goes behind the same cover the mode buttons use.
    if (this.mechanism.solvingIsDeferred) {
      void this.loading
        .during('Solving motion…', () => this.mechanism.solveNow())
        .then(() => this.startPlaying());
      return;
    }
    this.startPlaying();
  }

  stop(): void {
    this.mechanism.clearStartMoved();
    if (!this.canPlay) return;
    this.mechanism.setAllPlaying(false);
    this.settings.animating.next(false);
    this.mechanism.easeToStart();
    this.tutorial.record('stop');
  }

  private startPlaying(): void {
    if (!this.mechanism.oneValidMechanismExists()) return;
    if (!this.mechanism.isPlaying) this.analytics.trackOnce('playback_start');
    // Every row, not just the shared flag: unsynced it is the rows that run.
    this.mechanism.setAllPlaying(!this.mechanism.isPlaying);
    this.tutorial.record(this.mechanism.isPlaying ? 'play' : 'pause');
    this.settings.animating.next(!this.mechanism.isAtStartPose());
    if (this.mechanism.isPlaying && this.viewport.isPhone()) this.grid?.fitMotionIfClipped();
  }
}
