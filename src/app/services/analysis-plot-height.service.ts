import { Injectable, computed, inject } from '@angular/core';
import { ViewportService } from './viewport.service';
import { SelectedTabService } from '../selected-tab.service';

/** A phone's split-view plot: fits cleanly with both axes in Half. */
export const PHONE_PLOT_HEIGHT = 116;
/** A phone's expanded plot when the Analysis sheet is raised to Full. */
export const PHONE_PLOT_FULL_HEIGHT = 216;
/** A plot on a desk or a tablet: room enough to read a peak's shape. */
export const DESK_PLOT_HEIGHT = 150;

/**
 * How tall an analysis plot draws.
 *
 * Every plot keeps the same height however many are open. On phones, expanding
 * the Analysis sheet to Full gives the active plot a tall, dedicated canvas so
 * curves, peaks, and both axes can be read together.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisPlotHeightService {
  private readonly viewport = inject(ViewportService);
  private readonly tabs = inject(SelectedTabService);

  readonly height = computed((): number => {
    if (!this.viewport.isPhone()) return DESK_PLOT_HEIGHT;
    return this.tabs.sheetHeight() === 'full' ? PHONE_PLOT_FULL_HEIGHT : PHONE_PLOT_HEIGHT;
  });
}
