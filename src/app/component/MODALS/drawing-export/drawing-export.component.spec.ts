// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_DXF_EXPORT_OPTIONS,
  DxfExportService,
} from '../../../services/export/dxf/dxf-export.service';
import { DrawingExportComponent } from './drawing-export.component';

describe('DrawingExportComponent', () => {
  /** A drawing with geometry, one traced joint and no forces, unless said otherwise. */
  const exportService = {
    create: vi.fn().mockReturnValue({
      name: 'four-bar.dxf',
      mime: 'application/dxf;charset=utf-8',
      content: 'DXF',
      blob: new Blob(['DXF']),
      parts: ['four-bar.dxf'],
    }),
    summarize: vi.fn().mockReturnValue({
      entities: 42,
      layers: 7,
      width: 24,
      height: 18,
      unit: 'cm',
      shapes: { strokes: 'M0 0L10 10', holes: [{ cx: 4, cy: 4, r: 2 }] },
    }),
    hasGeometry: vi.fn().mockReturnValue(true),
    hasTracedJoint: vi.fn().mockReturnValue(true),
    originJointChoices: vi.fn().mockReturnValue([{ id: 'A', name: 'A' }]),
    firstGroundJointName: vi.fn().mockReturnValue('A'),
    projectUnit: vi.fn().mockReturnValue('cm'),
    fileNames: vi.fn().mockReturnValue(['mechanism (cm).dxf', 'mechanism-joints.csv']),
    downloadName: vi.fn().mockReturnValue('mechanism.zip'),
    pinWarning: vi.fn().mockReturnValue(''),
    pinDiameter: vi.fn().mockImplementation((options) => options.pinDiameter ?? 0.13),
  };

  function render() {
    const fixture = TestBed.createComponent(DrawingExportComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, element: fixture.nativeElement };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    exportService.hasGeometry.mockReturnValue(true);
    exportService.hasTracedJoint.mockReturnValue(true);
    exportService.originJointChoices.mockReturnValue([{ id: 'A', name: 'A' }]);
    await TestBed.configureTestingModule({ imports: [DrawingExportComponent] })
      .overrideProvider(DxfExportService, { useValue: exportService })
      .compileComponents();
  });

  it('offers every origin joint in the select, preserving joint identity', () => {
    const choices = [...'ABCDEFGHIJKP'].map((id) => ({ id, name: `Joint ${id}` }));
    exportService.originJointChoices.mockReturnValue(choices);
    const { component, fixture, element } = render();
    (element.querySelector('[data-section="geometry"]') as HTMLButtonElement).click();
    component.touch({ origin: 'joint' });
    fixture.detectChanges();
    const select = element.querySelector('#cad-origin-joint') as HTMLSelectElement;
    expect(select.options).toHaveLength(12);
    expect(select.value).toBe('A');
    select.value = 'P';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(component.options.originJointId).toBe('P');
  });

  it('opens on the destination most readers are heading for', () => {
    const { component } = render();
    expect(component.preset).toBe('build');
    expect(component.options).toEqual(DEFAULT_DXF_EXPORT_OPTIONS);
  });

  it('leaves the preset the moment a detail is changed, and offers the way back', () => {
    const { component, fixture, element } = render();
    expect(element.querySelector('.linkButton')).toBeNull();
    component.touch({ includeLabels: true });
    fixture.detectChanges();
    expect(component.preset).toBe('custom');
    expect(element.querySelector('[data-preset="custom"]')).not.toBeNull();
    // The values are kept: Custom describes where they are, not a mode.
    expect(component.options.includeLabels).toBe(true);
    expect(component.options.perLinkLayers).toBe(true);
    (element.querySelector('.linkButton') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.preset).toBe('build');
    expect(component.options.includeLabels).toBe(false);
  });

  it('switches to the reference sketch preset', () => {
    const { component, fixture, element } = render();
    (element.querySelector('[data-preset="reference"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.options.origin).toBe('model');
    expect(component.options.jointCircles).toBe('marks');
  });

  it('keeps file-level choices out of Custom, and the pin the size it is', () => {
    const { component, fixture, element } = render();
    // Neither preset has an opinion about the file's name or its units, so
    // changing one must not raise a "Reset to Build parts" offering to undo
    // something it would not undo.
    component.chooseUnit('m');
    component.set({ fileName: 'four-bar' });
    fixture.detectChanges();
    expect(component.preset).toBe('build');
    expect(element.querySelector('.linkButton')).toBeNull();
    expect(component.effectiveUnit).toBe('m');
    // A pin nobody chose is derived from the drawing and already follows the
    // unit, so changing units leaves it unset rather than pinning it down.
    expect(component.options.pinDiameter).toBeUndefined();

    // One that was typed is a physical hole, and keeps its size across units.
    component.chooseUnit('cm');
    component.touch({ pinDiameter: 0.6 });
    component.chooseUnit('m');
    expect(component.options.pinDiameter).toBeCloseTo(0.006, 6);
    component.chooseUnit('in');
    expect(component.options.pinDiameter).toBeCloseTo(0.6 / 2.54, 4);
    // Back where it started, to within the rounding that keeps the field
    // showing a number somebody could have typed.
    component.chooseUnit('cm');
    expect(component.options.pinDiameter).toBeCloseTo(0.6, 3);
  });

  it('refuses a control it cannot offer', () => {
    exportService.hasTracedJoint.mockReturnValue(false);
    const { component } = render();
    const before = component.options.includeTracedPaths;
    component.toggle('includeTracedPaths');
    expect(component.options.includeTracedPaths).toBe(before);
  });

  it('refuses to export an empty grid', () => {
    exportService.hasGeometry.mockReturnValue(false);
    const { component, element } = render();
    const button = element.querySelector('button[mat-flat-button]') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    component.download();
    expect(exportService.create).not.toHaveBeenCalled();
  });

  it('downloads exactly what the dialog is showing', () => {
    const { component } = render();
    component.options.fileName = 'four-bar';
    component.touch({ includeLabels: true });
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:dxf');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    component.download();

    expect(exportService.create).toHaveBeenCalledWith(component.options);
    expect(createUrl).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith('blob:dxf');
  });

  it.each([-1, 0, NaN, Infinity])(
    'refuses an invalid pin diameter (%s) without exporting missing holes',
    (diameter) => {
      const { component, fixture, element } = render();
      component.touch({ pinDiameter: diameter });
      fixture.detectChanges();
      expect(component.warning).not.toBe('');
      expect(element.querySelector('button[mat-flat-button]').disabled).toBe(true);
      component.download();
      expect(exportService.create).not.toHaveBeenCalled();

      // Omitting holes is a deliberate geometry choice, independent of their size.
      component.touch({ jointCircles: 'marks' });
      fixture.detectChanges();
      expect(element.querySelector('button[mat-flat-button]').disabled).toBe(false);
    }
  );
});
