import { Injectable, computed, inject } from '@angular/core';
import { ViewportService } from './viewport.service';

/** A phone's plot: its sheet is short. */
export const PHONE_PLOT_HEIGHT = 116;
/** A plot on a desk or a tablet: room enough to read a peak's shape. */
export const DESK_PLOT_HEIGHT = 150;

/**
 * How tall an analysis plot draws.
 *
 * Every plot keeps the same height however many are open. Shrinking them so
 * three fit the panel at once was tried and given back: a flatter curve is
 * harder to read than a panel that scrolls, and the panel says when it does.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisPlotHeightService {
  private readonly viewport = inject(ViewportService);

  readonly height = computed((): number =>
    this.viewport.isPhone() ? PHONE_PLOT_HEIGHT : DESK_PLOT_HEIGHT
  );
}
