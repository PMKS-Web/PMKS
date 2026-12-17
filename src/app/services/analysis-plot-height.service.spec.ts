import { TestBed } from '@angular/core/testing';
import {
  AnalysisPlotHeightService,
  DESK_PLOT_HEIGHT,
  PHONE_PLOT_HEIGHT,
} from './analysis-plot-height.service';
import { ViewportService } from './viewport.service';

describe('AnalysisPlotHeightService', () => {
  let heights: AnalysisPlotHeightService;
  let viewport: ViewportService;

  beforeEach(() => {
    heights = TestBed.inject(AnalysisPlotHeightService);
    viewport = TestBed.inject(ViewportService);
  });

  it('draws a plot at its full height on a desk', () => {
    viewport.isPhone.set(false);
    expect(heights.height()).toBe(DESK_PLOT_HEIGHT);
  });

  it('draws a phone plot shorter, to fit the sheet', () => {
    viewport.isPhone.set(true);
    expect(heights.height()).toBe(PHONE_PLOT_HEIGHT);
  });
});
