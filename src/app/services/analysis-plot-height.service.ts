import { Injectable, computed, inject } from '@angular/core';
import { ViewportService } from './viewport.service';
import { SelectedTabService, TabID } from '../selected-tab.service';
import { AnalysisPanelStateService } from './analysis-panel-state.service';

/** A phone's split-view Kinematic plot: keeps both axes visible in Half. */
export const PHONE_PLOT_HEIGHT = 116;
/** A phone's expanded Kinematic plot when the Analysis sheet is raised to Full. */
export const PHONE_PLOT_FULL_HEIGHT = 156;
/** Force Analysis carries Static/In-motion tabs plus an accordion header above the plot. */
export const PHONE_FORCE_PLOT_HEIGHT = 108;
export const PHONE_FORCE_PLOT_FULL_HEIGHT = 144;
/** A plot on a desk: room enough to read a peak's shape. */
export const DESK_PLOT_HEIGHT = 150;
/** Taller plots on touch tablets where more vertical panel room is available. */
export const TABLET_PLOT_HEIGHT = 178;
export const TABLET_WIDE_PLOT_HEIGHT = 224;

/**
 * How tall an analysis plot draws.
 *
 * Every plot keeps the same height however many are open. On phones, Force
 * Analysis leaves extra vertical room for its Static/In-motion tabs and
 * per-link reaction header so both axes and X/Y extrema stay clear of the
 * transport bar in Half and Full alike. On touch tablets, plots scale up
 * comfortably and grow further when the analysis drawer widens.
 */
@Injectable({ providedIn: 'root' })
export class AnalysisPlotHeightService {
  private readonly viewport = inject(ViewportService);
  private readonly tabs = inject(SelectedTabService);
  private readonly panelState = inject(AnalysisPanelStateService);

  readonly height = computed((): number => {
    if (this.viewport.isPhone()) {
      const isForce = this.tabs.currentTab() === TabID.FORCE;
      if (this.tabs.sheetHeight() === 'full' && !this.panelState.tutorialBand()) {
        return isForce ? PHONE_FORCE_PLOT_FULL_HEIGHT : PHONE_PLOT_FULL_HEIGHT;
      }
      return isForce ? PHONE_FORCE_PLOT_HEIGHT : PHONE_PLOT_HEIGHT;
    }
    if (this.viewport.isTouch()) {
      return this.panelState.widePanel() ? TABLET_WIDE_PLOT_HEIGHT : TABLET_PLOT_HEIGHT;
    }
    return DESK_PLOT_HEIGHT;
  });
}
