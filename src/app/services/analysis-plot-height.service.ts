import { Injectable, computed, inject, signal } from '@angular/core';
import { ViewportService } from './viewport.service';

/** A phone's plot, whatever else is open: its sheet is short either way. */
export const PHONE_PLOT_HEIGHT = 116;
/** One graph open on a desk or a tablet: room enough to read a peak's shape. */
export const SOLE_PLOT_HEIGHT = 150;
/** Several open at once, so the last of them and what follows stay in reach. */
export const SHARED_PLOT_HEIGHT = 126;

/**
 * How tall an analysis plot draws, from how many are open.
 *
 * A single tall plot is easier to read, but the panel stacks them: with
 * Position, Velocity and Acceleration all open at the taller height, the third
 * plot and the Show on Drawing switches under it fell below the panel's edge.
 * So a plot is tall while it is the only one open, and every open plot gives
 * the height back as soon as a second one opens. A plot exists only while its
 * row is open, so counting the mounted plots is counting the open ones.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisPlotHeightService {
  private readonly viewport = inject(ViewportService);
  private readonly open = signal(0);

  readonly height = computed((): number => {
    if (this.viewport.isPhone()) return PHONE_PLOT_HEIGHT;
    return this.open() > 1 ? SHARED_PLOT_HEIGHT : SOLE_PLOT_HEIGHT;
  });

  opened(): void {
    this.open.update((count) => count + 1);
  }

  closed(): void {
    this.open.update((count) => Math.max(0, count - 1));
  }
}
