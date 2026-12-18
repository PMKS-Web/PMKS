import { ComponentFixture, TestBed } from '@angular/core/testing';
import ApexCharts from 'apexcharts';
import { AnalysisApexChartComponent } from './analysis-apex-chart.component';

class FakeApexCharts {
  static instances: FakeApexCharts[] = [];
  /** When set, the first drawing waits for it, as a slow real one would. */
  static drawing: Promise<void> | undefined;

  // Draws the groups Apex adds annotations into, as the real one does: the
  // wrapper adds an annotation only where its group is on the page.
  render = vi.fn(async () => {
    await FakeApexCharts.drawing;
    for (const kind of ['xaxis', 'yaxis', 'point']) {
      const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.classList.add(`apexcharts-${kind}-annotations`);
      this.host.appendChild(group);
    }
    return this;
  });
  updateOptions = vi.fn().mockResolvedValue(this);
  destroy = vi.fn();
  clearAnnotations = vi.fn();
  addXaxisAnnotation = vi.fn();
  addPointAnnotation = vi.fn();

  constructor(
    public host: HTMLElement,
    public options: ApexCharts.ApexOptions
  ) {
    FakeApexCharts.instances.push(this);
  }
}

describe('AnalysisApexChartComponent', () => {
  let fixture: ComponentFixture<AnalysisApexChartComponent>;
  let originalApexCharts: typeof ApexCharts | undefined;
  const chartWindow = window as unknown as { ApexCharts?: typeof ApexCharts };

  beforeEach(async () => {
    originalApexCharts = chartWindow.ApexCharts;
    FakeApexCharts.instances = [];
    chartWindow.ApexCharts = FakeApexCharts as unknown as typeof ApexCharts;
    await TestBed.configureTestingModule({
      imports: [AnalysisApexChartComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(AnalysisApexChartComponent);
  });

  afterEach(() => {
    fixture.destroy();
    chartWindow.ApexCharts = originalApexCharts;
    TestBed.resetTestingModule();
  });

  it('renders from the eager browser bundle without importing a deferred module', async () => {
    fixture.componentRef.setInput('chart', { type: 'line' });
    fixture.componentRef.setInput('series', [{ name: 'X', data: [1, 2] }]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(FakeApexCharts.instances).toHaveLength(1);
    expect(FakeApexCharts.instances[0].host).toBe(
      fixture.nativeElement.querySelector('div:not(.chart-render-error)')
    );
    expect(FakeApexCharts.instances[0].options.series).toEqual([{ name: 'X', data: [1, 2] }]);
    expect(FakeApexCharts.instances[0].options).not.toHaveProperty('markers');
    expect(FakeApexCharts.instances[0].render).toHaveBeenCalledOnce();
  });

  it('updates an existing chart and delegates animation annotations', async () => {
    fixture.componentRef.setInput('chart', { type: 'line' });
    fixture.componentRef.setInput('series', [{ name: 'X', data: [1, 2] }]);
    fixture.detectChanges();
    await fixture.whenStable();
    const chart = FakeApexCharts.instances[0];

    fixture.componentRef.setInput('colors', ['#313aa7']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.addXaxisAnnotation({ x: 1 }, false);
    fixture.componentInstance.addPointAnnotation({ x: 1, y: 2 }, false);
    fixture.componentInstance.clearAnnotations();

    expect(FakeApexCharts.instances).toHaveLength(1);
    expect(chart.updateOptions).toHaveBeenCalledWith(
      expect.objectContaining({ colors: ['#313aa7'] }),
      false,
      true
    );
    expect(chart.addXaxisAnnotation).toHaveBeenCalledWith({ x: 1 }, false);
    expect(chart.addPointAnnotation).toHaveBeenCalledWith({ x: 1, y: 2 }, false);
    expect(chart.clearAnnotations).toHaveBeenCalledOnce();
  });

  // The instance exists from its construction; the groups an annotation goes
  // into only once the first drawing resolves. One asked for in between waits.
  it('holds an annotation asked for during the first drawing until it is drawn', async () => {
    let finish!: () => void;
    FakeApexCharts.drawing = new Promise<void>((resolve) => (finish = resolve));
    fixture.componentRef.setInput('chart', { type: 'line' });
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    const chart = FakeApexCharts.instances[0];
    expect(chart.render).toHaveBeenCalledOnce();

    fixture.componentInstance.addXaxisAnnotation({ x: 1 }, false);
    expect(chart.addXaxisAnnotation).not.toHaveBeenCalled();
    finish();
    FakeApexCharts.drawing = undefined;
    await new Promise((resolve) => setTimeout(resolve));
    expect(chart.addXaxisAnnotation).toHaveBeenCalledWith({ x: 1 }, false);
  });

  it('leaves an annotation to the options when its group is not on the page', async () => {
    fixture.componentRef.setInput('chart', { type: 'line' });
    fixture.detectChanges();
    await fixture.whenStable();
    const chart = FakeApexCharts.instances[0];
    chart.host.querySelector('.apexcharts-xaxis-annotations')!.remove();

    expect(() => fixture.componentInstance.addXaxisAnnotation({ x: 1 }, false)).not.toThrow();
    expect(chart.addXaxisAnnotation).not.toHaveBeenCalled();
  });

  it('hands a new grid padding to the layout Apex actually reads', async () => {
    fixture.componentRef.setInput('chart', { type: 'line' });
    fixture.componentRef.setInput('grid', { padding: { left: 0, right: 6 } });
    fixture.detectChanges();
    await fixture.whenStable();
    // Apex 5.15 keeps the padding object it was built with, and any room it
    // once added for a wide end label, across every later update.
    const held = { left: 0, right: 6 };
    const chart = FakeApexCharts.instances[0] as unknown as {
      dimensions: { gridPad: typeof held; xPadRight: number; xPadLeft: number };
    };
    chart.dimensions = { gridPad: held, xPadRight: 12, xPadLeft: 0 };

    fixture.componentRef.setInput('grid', { padding: { left: 0, right: 12 } });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(chart.dimensions.gridPad).toBe(held);
    expect(held.right).toBe(12);
    expect(chart.dimensions.xPadRight).toBe(0);
  });

  it('shows a diagnostic instead of leaving a blank chart when the renderer is unavailable', async () => {
    chartWindow.ApexCharts = undefined;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fixture.componentRef.setInput('chart', { type: 'line' });
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The renderer is fetched on demand; jsdom fetches nothing, so fail the download.
    const script = document.head.querySelector<HTMLScriptElement>(
      'script[src$="apexcharts.min.js"]'
    );
    expect(script).not.toBeNull();
    script!.dispatchEvent(new Event('error'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain(
      'Graph rendering failed'
    );
  });
});
