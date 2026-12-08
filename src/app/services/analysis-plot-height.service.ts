import { Injectable, computed, inject } from '@angular/core';
import { ViewportService } from './viewport.service';
import { SelectedTabService } from '../selected-tab.service';
import { AnalysisPanelStateService } from './analysis-panel-state.service';

/** A phone's split-view plot: fits cleanly with both axes and stats in Half. */
export const PHONE_PLOT_HEIGHT = 116;
/** A phone's expanded plot when the Analysis sheet is raised to Full. */
export const PHONE_PLOT_FULL_HEIGHT = 158;
/** A plot on a desk: room enough to read a peak's shape. */
export const DESK_PLOT_HEIGHT = 150;
/** Taller plots on touch tablets where more vertical panel room is available. */
export const TABLET_PLOT_HEIGHT = 178;
export const TABLET_WIDE_PLOT_HEIGHT = 224;

/**
 * How tall an analysis plot draws.
 *
 * Every plot keeps the same height however many are open. On phones, expanding
 * the Analysis sheet to Full gives the active plot a tall, dedicated canvas so
 * curves, peaks, both axes, and stats can be read together. On touch tablets,
 * plots scale up comfortably and grow further when the analysis drawer widens.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisPlotHeightService {
  private readonly viewport = inject(ViewportService);
  private readonly tabs = inject(SelectedTabService);
  private readonly panelState = inject(AnalysisPanelStateService);

  readonly height = computed((): number => {
    if (this.viewport.isPhone()) {
      return this.tabs.sheetHeight() === 'full' ? PHONE_PLOT_FULL_HEIGHT : PHONE_PLOT_HEIGHT;
    }
    if (this.viewport.isTouch()) {
      return this.panelState.widePanel() ? TABLET_WIDE_PLOT_HEIGHT : TABLET_PLOT_HEIGHT;
    }
    return DESK_PLOT_HEIGHT;
  });
}
