import { TestBed } from '@angular/core/testing';
import { MechanismService } from './mechanism.service';
import { UrlGenerationService } from './url-generation.service';
import { UrlProcessorService } from './url-processor.service';
import { TEMPLATE_LINKAGES } from '../component/MODALS/templates/template-linkages';
import { ActiveObjService } from './active-obj.service';
import { SaveHistoryService } from './save-history.service';
import { SvgGridService } from './svg-grid.service';
import { RealLink } from '../model/link';
import { RealJoint } from '../model/joint';
import { NotificationService } from './notification.service';
import { AnalyticsService } from './analytics.service';

describe('malformed address recovery', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    vi.useRealTimers();
  });

  it.each(['?%', '#%', '?%E0%A4%A', '#backdrop=%E0%A4%A'])(
    'finishes startup and reports an invalid link for %s',
    (address) => {
      vi.useFakeTimers();
      window.history.replaceState({}, '', '/' + address);
      const failure = vi.fn();
      TestBed.configureTestingModule({
        providers: [{ provide: NotificationService, useValue: { failure } }],
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const urls = TestBed.inject(UrlProcessorService);

      expect(urls.wantsLibrary).toBe(false);
      expect(urls.wantsBackdropFor).toBeNull();
      expect(window.location.search).toBe('');
      expect(window.location.hash).toBe('');
      expect(TestBed.inject(MechanismService).joints).toHaveLength(0);
      vi.advanceTimersByTime(0);
      expect(failure).toHaveBeenCalledWith('url.undecodable', expect.any(String));
    }
  );

  it('counts a link by what its decode found: a link, a bad link, or nothing at all', () => {
    const entryFor = (address: string) => {
      TestBed.resetTestingModule();
      window.history.replaceState({}, '', '/?' + address);
      TestBed.configureTestingModule({
        providers: [{ provide: NotificationService, useValue: { failure: () => undefined } }],
      });
      const track = vi.spyOn(AnalyticsService.prototype, 'track');
      TestBed.inject(UrlProcessorService);
      const call = (track.mock.calls as unknown[][]).find(([name]) => name === 'app_start');
      track.mockRestore();
      return (call?.[1] as { entry?: string } | undefined)?.entry;
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = TEMPLATE_LINKAGES['4-Bar'];
    // The last character is the checksum's; changing it is what a link
    // truncated or mangled in transit looks like to the decoder.
    const broken = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');

    expect(entryFor(good)).toBe('link');
    expect(entryFor(broken)).toBe('bad_link');
    // A share's tracking parameters bring no mechanism: an empty grid.
    expect(entryFor('utm_source=twitter')).toBe('blank');
  });

  it('still opens a valid mechanism with a percent-encoded backdrop name', () => {
    window.history.replaceState({}, '', '/?' + TEMPLATE_LINKAGES['4-Bar'] + '#backdrop=Four%20Bar');
    TestBed.configureTestingModule({});
    const urls = TestBed.inject(UrlProcessorService);
    expect(urls.wantsBackdropFor).toBe('Four Bar');
    expect(TestBed.inject(MechanismService).joints.length).toBeGreaterThan(0);
  });
});

/**
 * Opening a linkage over one that is already running.
 *
 * The rebuild that follows a load puts the editable joints back on sample 0
 * first, because those joints are both what the grid draws and what the rebuild
 * reads as t = 0. When the load is a *different* linkage, that pairs the joints
 * that have just arrived against the solved samples of the ones they replaced —
 * matched up by array index, with nothing checking that the two describe the
 * same mechanism. A short linkage opened over a long one came up wearing the
 * old one's pose; a long one opened over a short one ran off the end of the
 * samples and drew at NaN.
 */
describe('opening a linkage while another is animating', () => {
  let mechanism: MechanismService;
  let urls: UrlProcessorService;

  // A four-bar has fewer joints than a Jansen leg, so loading the second over
  // the first is the case with no sample left to pair against — the one that
  // produced NaN rather than merely the wrong picture.
  const SHORT = TEMPLATE_LINKAGES['4-Bar'];
  const LONG = TEMPLATE_LINKAGES['Jansen_Leg'];

  const load = (payload: string) => urls.updateFromURL(payload, false, true, false);
  const pose = () => mechanism.joints.map((joint) => ({ id: joint.id, x: joint.x, y: joint.y }));

  beforeEach(() => {
    TestBed.configureTestingModule({});
    mechanism = TestBed.inject(MechanismService);
    urls = TestBed.inject(UrlProcessorService);
  });

  // A static, so it outlives the TestBed and a spec that leaves it playing
  // fails whatever runs next.
  afterEach(() => {
    mechanism.isPlaying = false;
    mechanism.animate(0, false);
  });

  it('opens the new linkage at its own start pose, not the old one at its', () => {
    load(LONG);
    const rested = pose();
    expect(rested.length).toBeGreaterThan(0);

    load(SHORT);
    // Well away from the start pose, and playing: only paused-at-zero counts as
    // resting, because playback draws blended past its own sample.
    mechanism.animate(40, true);
    expect(mechanism.joints.some((joint) => joint.x !== 0)).toBe(true);

    load(LONG);
    expect(pose()).toEqual(rested);
  });

  it('never leaves a joint at NaN when the new linkage is the longer one', () => {
    load(SHORT);
    mechanism.animate(40, true);
    load(LONG);

    for (const joint of mechanism.joints) {
      expect(Number.isFinite(joint.x), `${joint.id}.x`).toBe(true);
      expect(Number.isFinite(joint.y), `${joint.id}.y`).toBe(true);
    }
  });

  it('stops playback rather than running the new linkage on the old clock', () => {
    load(SHORT);
    mechanism.animate(40, true);
    expect(mechanism.isPlaying).toBe(true);

    load(LONG);
    expect(mechanism.isPlaying).toBe(false);
    expect(mechanism.mechanismTimeStep).toBe(0);
  });
});

describe('transient multi-selection through URL-backed history', () => {
  let mechanism: MechanismService;
  let urls: UrlProcessorService;
  let active: ActiveObjService;
  const FOUR_BAR = TEMPLATE_LINKAGES['4-Bar'];

  beforeEach(() => {
    TestBed.configureTestingModule({});
    mechanism = TestBed.inject(MechanismService);
    urls = TestBed.inject(UrlProcessorService);
    active = TestBed.inject(ActiveObjService);
    urls.updateFromURL(FOUR_BAR, false, true, false);
  });

  it('reconstructs every typed selection identity against newly decoded objects', () => {
    // A selection holds one kind at a time, so each kind is asked on its own.
    const kinds = [
      () => mechanism.joints.filter((one): one is RealJoint => one instanceof RealJoint),
      () => mechanism.links.filter((one): one is RealLink => one instanceof RealLink),
    ];
    for (const partsOfKind of kinds) {
      const [first, second] = partsOfKind();
      active.replacePartSelection(first);
      active.togglePartSelection(second);
      const before = active.selectedParts;
      const refs = active.selectedPartRefs;

      urls.updateFromURL(FOUR_BAR, false, true, false, true);

      expect(active.selectedPartRefs).toEqual(refs);
      expect(active.selectedParts).toHaveLength(2);
      expect(active.selectedParts[0]).not.toBe(before[0]);
      expect(active.selectedParts[1]).not.toBe(before[1]);
      expect(active.objType).toBe('MultiSelection');
    }
  });
});

describe('openFile rollback on late failure', () => {
  const FOUR_BAR = TEMPLATE_LINKAGES['4-Bar'];
  const WATT = TEMPLATE_LINKAGES['Watt_I'];

  it('leaves history, selection, and playback step intact when framing throws', () => {
    TestBed.configureTestingModule({});
    const mechanism = TestBed.inject(MechanismService);
    const urls = TestBed.inject(UrlProcessorService);
    const active = TestBed.inject(ActiveObjService);
    const history = TestBed.inject(SaveHistoryService);
    const svgGrid = TestBed.inject(SvgGridService);

    urls.updateFromURL(FOUR_BAR, false, true, true);
    const beforeJointIds = mechanism.joints.map((j) => j.id).sort();
    const firstJoint = mechanism.joints.find((j): j is RealJoint => j instanceof RealJoint)!;
    active.replacePartSelection(firstJoint);
    mechanism.animate(15, false);
    const canUndoBefore = history.canUndo();
    const canRedoBefore = history.canRedo();

    const fitSpy = vi.spyOn(svgGrid, 'scaleToFitLinkage').mockImplementationOnce(() => {
      throw new Error('Simulated framing failure');
    });

    expect(() => urls.openFile(WATT)).toThrow('Simulated framing failure');
    expect(fitSpy).toHaveBeenCalledTimes(1);
    expect(mechanism.joints.map((j) => j.id).sort()).toEqual(beforeJointIds);
    expect(active.selectedJoint?.id).toBe(firstJoint.id);
    expect(mechanism.mechanismTimeStep).toBe(15);
    expect(history.canUndo()).toBe(canUndoBefore);
    expect(history.canRedo()).toBe(canRedoBefore);
  });

  it('restores unsynced per-machine playback positions when framing throws', () => {
    TestBed.configureTestingModule({});
    const mechanism = TestBed.inject(MechanismService);
    const urls = TestBed.inject(UrlProcessorService);
    const svgGrid = TestBed.inject(SvgGridService);

    urls.updateFromURL(TEMPLATE_LINKAGES['Three_Machines'], false, true, true);
    mechanism.syncMechanisms = false;
    mechanism.seekMechanism(0, 2);
    const beforeClocks = mechanism.mechanisms.map((_, i) => mechanism.secondsOf(i));
    expect(beforeClocks[0]).toBeCloseTo(2, 4);
    expect(beforeClocks[1]).toBe(0);

    vi.spyOn(svgGrid, 'scaleToFitLinkage').mockImplementationOnce(() => {
      throw new Error('Simulated framing failure');
    });

    expect(() => urls.openFile(WATT)).toThrow('Simulated framing failure');
    expect(mechanism.syncMechanisms).toBe(false);
    expect(mechanism.secondsOf(0)).toBeCloseTo(beforeClocks[0], 4);
    expect(mechanism.secondsOf(1)).toBeCloseTo(beforeClocks[1], 4);
    expect(mechanism.secondsOf(2)).toBeCloseTo(beforeClocks[2], 4);
  });

  it('preserves redo entries when save() fails to encode the imported drawing', () => {
    TestBed.configureTestingModule({});
    const mechanism = TestBed.inject(MechanismService);
    const urls = TestBed.inject(UrlProcessorService);
    const history = TestBed.inject(SaveHistoryService);
    const urlGen = TestBed.inject(UrlGenerationService);

    urls.updateFromURL(FOUR_BAR, false, true, true);
    urls.updateFromURL(WATT, false, true, true);
    history.undo();
    expect(history.canRedo()).toBe(true);
    const beforeJointIds = mechanism.joints.map((j) => j.id).sort();

    const realGenerate = urlGen.generateUrlQuery.bind(urlGen);
    let calls = 0;
    vi.spyOn(urlGen, 'generateUrlQuery').mockImplementation(() => {
      calls++;
      // Call 1 captures `previous` in openFile; call 2 runs inside history.save().
      if (calls === 2) throw new Error('Simulated encode failure');
      return realGenerate();
    });

    expect(() => urls.openFile(WATT)).toThrow('Simulated encode failure');
    expect(mechanism.joints.map((j) => j.id).sort()).toEqual(beforeJointIds);
    expect(history.canRedo()).toBe(true);
  });
});
