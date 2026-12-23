import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { createMechanismHarness } from '../../../test-utils/mechanism-harness';
import { MechanismBuilder } from '../../services/transcoding/mechanism-builder';
import { StringTranscoder } from '../../services/transcoding/string-transcoder';
import { TEMPLATE_LINKAGES, TemplateID } from '../MODALS/templates/template-linkages';
import { SelectedTabService, TabID } from '../../selected-tab.service';
import { PlaybackPoint } from '../../model/playback-points';
import { ActiveObjService } from '../../services/active-obj.service';
import { MechanismService } from '../../services/mechanism.service';
import { NumberUnitParserService } from '../../services/number-unit-parser.service';
import { SettingsService } from '../../services/settings.service';
import { PlaybackBarComponent, PlaybackRow } from './playback-bar.component';
import { projectPlaybackMarkers } from './playback-markers';

/** The transport over a template, with the real mechanism behind it. */
async function createBar(template: TemplateID, synced = true, initialTab: TabID = TabID.EDIT) {
  const harness = createMechanismHarness();
  const decoder = new StringTranscoder();
  decoder.decodeURL(TEMPLATE_LINKAGES[template]);
  new MechanismBuilder(harness.service, decoder, harness.settings, harness.active).build(true);
  harness.service.syncMechanisms = synced;
  harness.service.updateMechanism();
  let currentTab = initialTab;
  const tabs = {
    getCurrentTab: () => currentTab,
    isAnalysisMode: () => currentTab === TabID.ANALYZE || currentTab === TabID.FORCE,
    setTab: (next: TabID) => {
      currentTab = next;
    },
  } as unknown as SelectedTabService;
  await TestBed.configureTestingModule({
    imports: [NoopAnimationsModule, PlaybackBarComponent],
    providers: [
      { provide: ActiveObjService, useValue: harness.active },
      { provide: MechanismService, useValue: harness.service },
      { provide: SettingsService, useValue: harness.settings },
      { provide: SelectedTabService, useValue: tabs },
    ],
  }).compileComponents();
  const fixture: ComponentFixture<PlaybackBarComponent> =
    TestBed.createComponent(PlaybackBarComponent);
  fixture.detectChanges();
  return {
    fixture,
    bar: fixture.componentInstance,
    service: harness.service,
    settings: harness.settings,
    setTab: (next: TabID) => {
      currentTab = next;
      fixture.detectChanges();
    },
  };
}

/** A row's own handle, as rendered. */
function handleOf(
  fixture: ComponentFixture<PlaybackBarComponent>,
  row: PlaybackRow
): HTMLInputElement {
  const label = fixture.componentInstance.scrubLabel(row);
  const handles = Array.from(
    (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input.rowScrubber')
  );
  const handle = handles.find((candidate) => candidate.getAttribute('aria-label') === label);
  if (!handle) throw new Error(`no handle labelled ${label}`);
  return handle;
}

/** Press a row's handle, move it to a value on its 0-1000 track, and let go. */
function releaseAt(
  fixture: ComponentFixture<PlaybackBarComponent>,
  row: PlaybackRow,
  value: number
): void {
  const handle = handleOf(fixture, row);
  handle.dispatchEvent(new Event('pointerdown'));
  handle.value = String(value);
  handle.dispatchEvent(new Event('input'));
  handle.dispatchEvent(new Event('change'));
}

/** Step a row's handle with the keyboard: a key press, then the value it commits. */
function stepTo(
  fixture: ComponentFixture<PlaybackBarComponent>,
  row: PlaybackRow,
  value: number
): void {
  const handle = handleOf(fixture, row);
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  handle.value = String(value);
  handle.dispatchEvent(new Event('input'));
  handle.dispatchEvent(new Event('change'));
}

describe('PlaybackBarComponent scrubbing back to the start', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lands the shared row exactly on the start from a sample short of it', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;

    releaseAt(fixture, row, 400);
    expect(service.isAtStartPose()).toBe(false);

    releaseAt(fixture, row, (row.anchorAt ?? 0) + 3);
    expect(service.isAtStartPose()).toBe(true);
  });

  it('lands an unsynced machine on its own start, wherever its seat is', async () => {
    const { fixture, bar, service } = await createBar('Straight_Line_Pair', false);
    const rows = bar.rows.filter((candidate) => candidate.isMechanism);
    expect(rows.length).toBe(2);
    const second = rows[1];

    releaseAt(fixture, second, ((second.anchorAt ?? 0) + 500) % 1000);
    expect(service.isAtStartPose()).toBe(false);

    releaseAt(fixture, second, (second.anchorAt ?? 0) + 3);
    expect(service.isAtStartPose()).toBe(true);
  });

  it('leaves a handle well clear of the seat where it was put', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;

    releaseAt(fixture, row, (row.anchorAt ?? 0) + 60);
    expect(service.isAtStartPose()).toBe(false);
  });

  it('lets an arrow key step the handle off the seat', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;
    const seat = row.anchorAt ?? 0;

    releaseAt(fixture, row, seat + 3);
    expect(service.isAtStartPose()).toBe(true);

    stepTo(fixture, row, seat + 1);
    expect(service.isAtStartPose()).toBe(false);
    expect(handleOf(fixture, row).value).toBe(String(seat + 1));
  });

  it('settles a click that moved nothing on a handle beside its seat', async () => {
    vi.useFakeTimers();
    try {
      const { fixture, bar, service } = await createBar('4-Bar');
      const row = bar.rows.find((candidate) => candidate.master)!;
      const seat = row.anchorAt ?? 0;

      stepTo(fixture, row, seat + 1);
      expect(service.isAtStartPose()).toBe(false);

      handleOf(fixture, row).dispatchEvent(new Event('pointerdown'));
      window.dispatchEvent(new Event('pointerup'));
      vi.runAllTimers();
      expect(service.isAtStartPose()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the pointer that pressed the handle, not another finger', async () => {
    vi.useFakeTimers();
    try {
      const { fixture, bar, service } = await createBar('4-Bar');
      const row = bar.rows.find((candidate) => candidate.master)!;
      const seat = row.anchorAt ?? 0;
      const pointer = (type: string, pointerId: number) =>
        Object.assign(new Event(type), { pointerId });

      stepTo(fixture, row, seat + 1);
      handleOf(fixture, row).dispatchEvent(pointer('pointerdown', 1));
      window.dispatchEvent(pointer('pointerup', 2));
      vi.runAllTimers();
      expect(service.isAtStartPose()).toBe(false);

      window.dispatchEvent(pointer('pointerup', 1));
      vi.runAllTimers();
      expect(service.isAtStartPose()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not take a key step after a click that moved nothing for a release', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;
    const seat = row.anchorAt ?? 0;

    handleOf(fixture, row).dispatchEvent(new Event('pointerdown'));
    stepTo(fixture, row, seat + 1);
    expect(service.isAtStartPose()).toBe(false);
  });
});

describe('PlaybackBarComponent touch on a rail', () => {
  afterEach(() => TestBed.resetTestingModule());

  /** A touch pointer event at a point on the screen. */
  const touch = (type: string, x: number, y: number) =>
    Object.assign(new Event(type), { pointerId: 7, pointerType: 'touch', clientX: x, clientY: y });

  /** Put a finger down on a handle, and have the range take a value under it. */
  function press(fixture: ComponentFixture<PlaybackBarComponent>, row: PlaybackRow, to: number) {
    const handle = handleOf(fixture, row);
    handle.dispatchEvent(touch('pointerdown', 100, 100));
    handle.value = String(to);
    handle.dispatchEvent(new Event('input'));
    return handle;
  }

  it('moves nothing while a finger has not shown which way it is going', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;
    press(fixture, row, 500);
    window.dispatchEvent(touch('pointermove', 103, 102));
    expect(service.isAtStartPose()).toBe(true);
  });

  it('scrubs once the finger goes sideways', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;
    press(fixture, row, 500);
    window.dispatchEvent(touch('pointermove', 120, 103));
    expect(service.isAtStartPose()).toBe(false);
  });

  it('leaves a vertical swipe to the rows and puts the handle back', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;
    const handle = press(fixture, row, 500);
    window.dispatchEvent(touch('pointermove', 102, 130));
    handle.value = '650';
    handle.dispatchEvent(new Event('input'));
    window.dispatchEvent(touch('pointercancel', 102, 160));
    expect(service.isAtStartPose()).toBe(true);
    expect(handle.value).toBe(String(row.scrub));
  });

  it('takes a tap that never moved to where it landed', async () => {
    const { fixture, bar, service } = await createBar('4-Bar');
    const row = bar.rows.find((candidate) => candidate.master)!;
    press(fixture, row, 500);
    window.dispatchEvent(touch('pointerup', 100, 100));
    expect(service.isAtStartPose()).toBe(false);
  });
});

describe('PlaybackBarComponent points of interest', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows toggle markers across Edit, Kinematic Analysis, and Force Analysis with no max-effort markers', async () => {
    const { fixture, bar, setTab } = await createBar('Punch_Press', true, TabID.EDIT);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('.poiMarker[data-poi-kind="toggle"]').length).toBe(2);
    expect(el.querySelectorAll('.poiMarker').length).toBe(2);

    setTab(TabID.ANALYZE);
    expect(el.querySelectorAll('.poiMarker[data-poi-kind="toggle"]').length).toBe(2);
    expect(el.querySelectorAll('.poiMarker').length).toBe(2);

    setTab(TabID.FORCE);
    expect(el.querySelectorAll('.poiMarker[data-poi-kind="toggle"]').length).toBe(2);
    expect(el.querySelectorAll('.poiMarker').length).toBe(2);

    // Every marker tooltip is a complete sentence ending with a period.
    const row = bar.rows[0];
    for (const marker of bar.markersFor(row)) {
      expect(marker.tooltip.endsWith('.')).toBe(true);
      expect(marker.ariaLabel.startsWith('Jump to ')).toBe(true);
    }
  });

  it('labels slot-driven reversals as limit positions rather than toggles', async () => {
    const { bar } = await createBar('Scotch_Yoke', true, TabID.EDIT);
    const markers = bar.markersFor(bar.rows[0]);
    const limits = markers.filter((m) => m.point.kind === 'limit');
    expect(limits).toHaveLength(2);
    expect(markers.filter((m) => m.point.kind === 'toggle')).toHaveLength(0);
    expect(limits[0].tooltip).toMatch(
      /^Limit position at .+, where output motion stops and reverses\. Click to jump here\.$/
    );
  });

  it('omits markers on the combined All row when synced and shows them per row when unsynced', async () => {
    const { fixture, service } = await createBar('Four_Bar_Inversions', true, TabID.EDIT);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('.mechRow').length).toBe(1);
    expect(el.querySelectorAll('.poiMarker').length).toBe(0);

    service.setSyncMechanisms(false);
    fixture.detectChanges();
    expect(el.querySelectorAll('.mechRow').length).toBe(4);
    expect(el.querySelectorAll('.poiMarker[data-poi-kind="toggle"]').length).toBeGreaterThanOrEqual(
      4
    );
  });

  it('jumps directly to a clicked marker pose and pauses playback', async () => {
    const { fixture, bar, service } = await createBar('Punch_Press', true, TabID.EDIT);
    const row = bar.rows[0];
    const target = bar.markersFor(row).find((m) => m.point.kind === 'toggle')!;
    expect(target).toBeDefined();

    service.setAllPlaying(true);
    fixture.detectChanges();
    expect(service.isMechanismPlaying(row.index)).toBe(true);

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.poiMarker[data-poi-kind="toggle"]'
    )!;
    button.click();
    fixture.detectChanges();

    expect(service.isMechanismPlaying(row.index)).toBe(false);
    expect(service.secondsOf(row.index)).toBeCloseTo(target.point.timeSeconds, 3);
  });

  it('measures each row rail width independently so wider subsequent phone rows do not over-cover markers', async () => {
    const { fixture, bar } = await createBar('Four_Bar_Inversions', false, TabID.EDIT);
    const el = fixture.nativeElement as HTMLElement;
    const wells = Array.from(el.querySelectorAll<HTMLElement>('.trackWell[data-row-id]'));
    expect(wells.length).toBeGreaterThanOrEqual(2);

    vi.spyOn(wells[0], 'getBoundingClientRect').mockReturnValue({
      width: 150,
      height: 24,
      top: 0,
      left: 0,
      right: 150,
      bottom: 24,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(wells[1], 'getBoundingClientRect').mockReturnValue({
      width: 330,
      height: 24,
      top: 0,
      left: 0,
      right: 330,
      bottom: 24,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fixture.detectChanges();

    const probePoint: PlaybackPoint = {
      id: 'probe-toggle',
      kind: 'toggle',
      sample: 10,
      at: 500,
      timeSeconds: 1,
    };
    const [row0, row1] = bar.rows;
    // 100 track units away from the thumb:
    // - 150px rail (126px travel) -> 12.6px < 20px overlap -> covered
    // - 330px rail (306px travel) -> 30.6px > 20px overlap -> clickable
    expect(bar.markersFor({ ...row0, scrub: 600, points: [probePoint] })[0].covered).toBe(true);
    expect(bar.markersFor({ ...row1, scrub: 600, points: [probePoint] })[0].covered).toBe(false);
  });
});

describe('projectPlaybackMarkers layout geometry', () => {
  const nupStub = {
    formatValueAndUnit: (value: number) => `${value.toFixed(2)} s`,
  } as unknown as NumberUnitParserService;

  const pointAt = (at: number, id = `toggle-${at}`): PlaybackPoint => ({
    id,
    kind: 'toggle',
    sample: Math.round(at / 3),
    at,
    timeSeconds: at / 100,
  });

  it('scales thumb coverage to actual pixel overlap on narrow vs. wide rails', () => {
    const pts = [pointAt(500)];

    // On a narrow 300px rail (276px thumb travel), 50 track units is 13.8px (< 20px overlap).
    expect(projectPlaybackMarkers(pts, 550, nupStub, 300)[0].covered).toBe(true);
    expect(projectPlaybackMarkers(pts, 580, nupStub, 300)[0].covered).toBe(false);

    // On a wide 800px rail (776px thumb travel), 35 track units is 27.2px (> 20px overlap).
    expect(projectPlaybackMarkers(pts, 535, nupStub, 800)[0].covered).toBe(false);
    expect(projectPlaybackMarkers(pts, 520, nupStub, 800)[0].covered).toBe(true);
  });

  it('shrinks hitWidthPx for closely spaced neighbors without shrinking widely spaced markers', () => {
    const close = [pointAt(500, 'a'), pointAt(521, 'b')];

    // On a 300px rail (276px travel), 21 track units is ~5.8px: each hit box shrinks to 5px
    // so neither button overlaps its neighbor's center.
    const narrow = projectPlaybackMarkers(close, 0, nupStub, 300);
    expect(narrow[0].hitWidthPx).toBe(5);
    expect(narrow[1].hitWidthPx).toBe(5);

    // On a 900px rail (876px travel), 21 track units is ~18.4px: full 16px hit boxes fit.
    const wide = projectPlaybackMarkers(close, 0, nupStub, 900);
    expect(wide[0].hitWidthPx).toBe(16);
    expect(wide[1].hitWidthPx).toBe(16);
  });
});
