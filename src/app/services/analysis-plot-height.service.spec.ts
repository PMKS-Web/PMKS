import { TestBed } from '@angular/core/testing';
import {
  AnalysisPlotHeightService,
  CROWDED_PLOT_HEIGHT,
  PHONE_PLOT_HEIGHT,
  SHARED_PLOT_HEIGHT,
  SOLE_PLOT_HEIGHT,
} from './analysis-plot-height.service';
import { ViewportService } from './viewport.service';

describe('AnalysisPlotHeightService', () => {
  let heights: AnalysisPlotHeightService;
  let viewport: ViewportService;

  beforeEach(() => {
    heights = TestBed.inject(AnalysisPlotHeightService);
    viewport = TestBed.inject(ViewportService);
    viewport.isPhone.set(false);
  });

  it('draws one open plot tall and gives the height back when a second opens', () => {
    heights.opened();
    expect(heights.height()).toBe(SOLE_PLOT_HEIGHT);
    heights.opened();
    expect(heights.height()).toBe(SHARED_PLOT_HEIGHT);
    heights.closed();
    expect(heights.height()).toBe(SOLE_PLOT_HEIGHT);
  });

  it('draws three open plots shorter still, so all three fit the panel', () => {
    heights.opened();
    heights.opened();
    heights.opened();
    expect(heights.height()).toBe(CROWDED_PLOT_HEIGHT);
    heights.closed();
    expect(heights.height()).toBe(SHARED_PLOT_HEIGHT);
  });

  it('keeps a phone at its own height however many are open', () => {
    viewport.isPhone.set(true);
    heights.opened();
    expect(heights.height()).toBe(PHONE_PLOT_HEIGHT);
    heights.opened();
    expect(heights.height()).toBe(PHONE_PLOT_HEIGHT);
  });

  it('never counts below none', () => {
    heights.closed();
    heights.opened();
    expect(heights.height()).toBe(SOLE_PLOT_HEIGHT);
  });
});
