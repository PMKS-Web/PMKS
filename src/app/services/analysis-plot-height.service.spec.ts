import { AnalysisPanelStateService } from './analysis-panel-state.service';
import { TestBed } from '@angular/core/testing';
import {
  AnalysisPlotHeightService,
  DESK_PLOT_HEIGHT,
  PHONE_FORCE_PLOT_FULL_HEIGHT,
  PHONE_FORCE_PLOT_HEIGHT,
  PHONE_PLOT_FULL_HEIGHT,
  PHONE_PLOT_HEIGHT,
} from './analysis-plot-height.service';
import { ViewportService } from './viewport.service';
import { SelectedTabService, TabID } from '../selected-tab.service';

describe('AnalysisPlotHeightService', () => {
  let heights: AnalysisPlotHeightService;
  let viewport: ViewportService;
  let tabs: SelectedTabService;

  beforeEach(() => {
    heights = TestBed.inject(AnalysisPlotHeightService);
    viewport = TestBed.inject(ViewportService);
    tabs = TestBed.inject(SelectedTabService);
  });

  it('draws a plot at its full height on a desk', () => {
    viewport.isPhone.set(false);
    expect(heights.height()).toBe(DESK_PLOT_HEIGHT);
  });

  it('draws a phone plot shorter at Half, and taller in the Full expanded view', () => {
    viewport.isPhone.set(true);
    tabs.setTab(TabID.ANALYZE);
    tabs.sheetHeight.set('half');
    expect(heights.height()).toBe(PHONE_PLOT_HEIGHT);
    tabs.sheetHeight.set('full');
    expect(heights.height()).toBe(PHONE_PLOT_FULL_HEIGHT);
  });

  it('leaves room for the folded lesson header and extrema in Full', () => {
    viewport.isPhone.set(true);
    tabs.setTab(TabID.ANALYZE);
    tabs.sheetHeight.set('full');
    const panel = TestBed.inject(AnalysisPanelStateService);
    panel.tutorialBand.set(true);
    expect(heights.height()).toBe(PHONE_PLOT_HEIGHT);
    tabs.setTab(TabID.FORCE);
    expect(heights.height()).toBe(PHONE_FORCE_PLOT_HEIGHT);
    panel.tutorialBand.set(false);
    expect(heights.height()).toBe(PHONE_FORCE_PLOT_FULL_HEIGHT);
  });

  it('gives phone Force Analysis a compact plot height so stats stay visible', () => {
    viewport.isPhone.set(true);
    tabs.setTab(TabID.FORCE);
    tabs.sheetHeight.set('half');
    expect(heights.height()).toBe(PHONE_FORCE_PLOT_HEIGHT);
    tabs.sheetHeight.set('full');
    expect(heights.height()).toBe(PHONE_FORCE_PLOT_FULL_HEIGHT);
  });
});
