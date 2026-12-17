import '../model/joint';
import { TestBed } from '@angular/core/testing';
import { RevJoint } from '../model/joint';
import { RealLink } from '../model/link';
import { ActiveObjService } from './active-obj.service';
import { AnalysisPanelStateService } from './analysis-panel-state.service';
import { LinkTraceService } from './link-trace.service';
import type { MechanismService } from './mechanism.service';
import type { SettingsService } from './settings.service';

/** Which CoM marks are painted with their own link's body, and which float on top (#403). */
describe('LinkTraceService.paintsMarkWithBody', () => {
  let traces: LinkTraceService;
  let active: { objType: string; selectedLink?: RealLink };
  let preview: string | null;
  let ab: RealLink;
  let bc: RealLink;
  let mechanism: MechanismService;
  let settings: SettingsService;

  const grid = (
    over: Partial<{ dragging: RealLink; paintedElsewhere: boolean; synthesis: boolean }> = {}
  ) => ({
    paintedElsewhere: false,
    synthesis: false,
    ...over,
  });

  beforeEach(() => {
    active = { objType: 'Nothing' };
    preview = null;
    TestBed.configureTestingModule({
      providers: [
        { provide: ActiveObjService, useValue: active },
        { provide: AnalysisPanelStateService, useValue: { previewCoM: () => preview } },
      ],
    });
    traces = TestBed.inject(LinkTraceService);
    const [a, b, c] = [new RevJoint('A', 0, 0), new RevJoint('B', 2, 0), new RevJoint('C', 2, 2)];
    ab = new RealLink('AB', [a, b]);
    bc = new RealLink('BC', [b, c]);
    ab.mass = 1;
    bc.mass = 1;
    const links = [ab, bc];
    mechanism = {
      links,
      getLinks: () => links,
      isVectorTraceOn: () => false,
    } as unknown as MechanismService;
    settings = {
      isShowCOM: { value: true },
      isSchematic: false,
      previewCoMLinkId: undefined,
    } as unknown as SettingsService;
  });

  const paints = (link: RealLink, over = {}) =>
    traces.paintsMarkWithBody(link, mechanism, settings, grid(over));

  it('paints an unselected link’s mark with its body', () => {
    expect(paints(ab)).toBe(true);
    expect(paints(bc)).toBe(true);
  });

  it('floats the mark of the selected, the dragged and the previewed link', () => {
    active.objType = 'Link';
    active.selectedLink = ab;
    expect(paints(ab)).toBe(false);
    expect(paints(bc)).toBe(true);
    expect(paints(bc, { dragging: bc })).toBe(false);
    preview = 'BC';
    expect(paints(bc)).toBe(false);
  });

  it('floats a mark whose body is painted over the links layer, in Schematic, and in Synthesis', () => {
    expect(paints(ab, { paintedElsewhere: true })).toBe(false);
    expect(paints(ab, { synthesis: true })).toBe(false);
    (settings as { isSchematic: boolean }).isSchematic = true;
    expect(paints(ab)).toBe(false);
  });

  it('paints nothing for a link that shows no mark, or is not a top-level link', () => {
    ab.mass = 0;
    expect(paints(ab)).toBe(false);
    const leaf = new RealLink('CD', [new RevJoint('C', 0, 0), new RevJoint('D', 1, 0)]);
    leaf.mass = 1;
    expect(paints(leaf)).toBe(false);
  });

  it('paints a massless link’s mark with its body once its path is traced', () => {
    ab.mass = 0;
    traces.toggle(ab);
    expect(paints(ab)).toBe(true);
  });
});
