// @vitest-environment jsdom
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { createMechanismHarness } from '../../../test-utils/mechanism-harness';
import { MechanismBuilder } from '../../services/transcoding/mechanism-builder';
import { StringTranscoder } from '../../services/transcoding/string-transcoder';
import { PART_LINK_TARGET } from '../BLOCKS/part-link/part-link-target';
import { TEMPLATE_LINKAGES } from '../MODALS/templates/template-linkages';
import { SelectedTabService, TabID } from '../../selected-tab.service';
import { ActiveObjService } from '../../services/active-obj.service';
import { RealJoint } from '../../model/joint';
import { MechanismService } from '../../services/mechanism.service';
import { MechanismPanelStateService } from '../../services/mechanism-panel-state.service';
import { SettingsService } from '../../services/settings.service';
import { MechanismPanelComponent } from './mechanism-panel.component';

/**
 * The machines on the grid, with nothing selected: every one in a list, or
 * one in detail, the same way in Edit and in the analysis modes.
 */
async function createPanel(payload: string, editable = false) {
  const harness = createMechanismHarness();
  const decoder = new StringTranscoder();
  decoder.decodeURL(payload);
  new MechanismBuilder(harness.service, decoder, harness.settings, harness.active).build(true);
  harness.service.updateMechanism();
  const data = harness;
  const tabs = {
    getCurrentTab: () => (editable ? TabID.EDIT : TabID.ANALYZE),
    isAnalysisMode: () => !editable,
  } as unknown as SelectedTabService;
  await TestBed.configureTestingModule({
    imports: [NoopAnimationsModule, MechanismPanelComponent],
    providers: [
      { provide: ActiveObjService, useValue: data.active },
      { provide: MechanismService, useValue: data.service },
      { provide: SettingsService, useValue: data.settings },
      { provide: SelectedTabService, useValue: tabs },
      { provide: PART_LINK_TARGET, useValue: { point: () => undefined, open: () => undefined } },
    ],
  }).compileComponents();
  const fixture: ComponentFixture<MechanismPanelComponent> =
    TestBed.createComponent(MechanismPanelComponent);
  fixture.componentRef.setInput('editable', editable);
  fixture.detectChanges();
  return { fixture, data };
}

const text = (fixture: ComponentFixture<unknown>, selector: string): string[] =>
  [...(fixture.nativeElement as HTMLElement).querySelectorAll(selector)].map(
    (node) => node.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  );

describe('MechanismPanelComponent', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lists every machine when none is picked, shows the one picked, and goes back', async () => {
    const { fixture, data } = await createPanel(TEMPLATE_LINKAGES['Straight_Line_Pair']);
    expect(text(fixture, '.machineRow')).toHaveLength(2);
    (fixture.nativeElement.querySelectorAll('.machineRow')[1] as HTMLElement).click();
    fixture.detectChanges();
    expect(data.active.objType).toBe('Mechanism');
    expect(data.active.selectedMechanismIndex).toBe(1);
    expect(text(fixture, '.machineRow')).toHaveLength(0);

    (fixture.nativeElement.querySelector('.backLink') as HTMLElement).click();
    fixture.detectChanges();
    expect(text(fixture, '.machineRow')).toHaveLength(2);
    fixture.destroy();
  });

  it('shows a lone machine in detail at once, with nothing to go back to', async () => {
    const { fixture } = await createPanel(TEMPLATE_LINKAGES['4-Bar']);
    expect(text(fixture, '.machineRow')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.backLink')).toBeNull();
    fixture.destroy();
  });

  it('in Edit, leaves family and link roles to analysis', async () => {
    const { fixture } = await createPanel(TEMPLATE_LINKAGES['4-Bar'], true);
    expect(fixture.nativeElement.querySelector('.familyFact')).toBeNull();
    // Nor a link's job (#276): only its size, each link on one row.
    expect(fixture.nativeElement.querySelector('.linkRole')).toBeNull();
    expect(text(fixture, '.linkLength').length).toBeGreaterThan(0);
    fixture.destroy();
  });

  it('never hides the Family, and says Motion only where no family does', async () => {
    const counted = await createPanel(TEMPLATE_LINKAGES['Pantograph']);
    expect(text(counted.fixture, '.familyFact')).toHaveLength(1);
    expect(text(counted.fixture, '.factLabel')).toContain('Motion');
    counted.fixture.destroy();
    TestBed.resetTestingModule();

    const none = await createPanel(TEMPLATE_LINKAGES['Elliptical_Trammel']);
    expect(text(none.fixture, '.familyFact')).toHaveLength(1);
    none.fixture.destroy();
    TestBed.resetTestingModule();

    const named = await createPanel(TEMPLATE_LINKAGES['4-Bar']);
    expect(text(named.fixture, '.familyFact')).toHaveLength(1);
    expect(text(named.fixture, '.factLabel')).not.toContain('Motion');
    named.fixture.destroy();
  });

  it('names a machine by the name its author gave it, without its code', async () => {
    const { fixture, data } = await createPanel(TEMPLATE_LINKAGES['Straight_Line_Pair'], true);
    data.service.renameMechanism(1, 'Straight arm');
    fixture.detectChanges();
    const rows = text(fixture, '.machineRow');
    expect(rows[1]).toContain('Straight arm');
    // In Edit the line under a name is how free it is, not what it is, and
    // no code: a machine is its name.
    expect(rows[1]).not.toContain('M2');
    expect(rows[1]).not.toContain('Peaucellier');
    fixture.destroy();
  });

  it('counts the ground as one of the links', async () => {
    const { fixture } = await createPanel(TEMPLATE_LINKAGES['4-Bar'], true);
    const labels = text(fixture, '.fact .factLabel');
    const values = text(fixture, '.fact .factValue');
    expect(values[labels.indexOf('Links')]).toMatch(/^4\b/);
    fixture.destroy();
  });

  it('gives a plate its joint count rather than its sides', async () => {
    const { fixture } = await createPanel(TEMPLATE_LINKAGES['Watt_I'], true);
    const sizes = text(fixture, '.linkLength');
    expect(sizes.some((size) => /^3\b/.test(size))).toBe(true);
    expect(sizes.some((size) => size.includes('·'))).toBe(false);
    fixture.destroy();
  });

  it('raises the banner only when something stops the machine running', async () => {
    const { fixture, data } = await createPanel(TEMPLATE_LINKAGES['4-Bar'], true);
    expect(fixture.nativeElement.querySelector('.mechBanner')).toBeNull();
    // Unground the rocker's pivot: now there is something to fix.
    const pivot = data.service.joints.find((joint) => joint.id === 'D') as RealJoint;
    pivot.ground = false;
    data.service.updateMechanism();
    fixture.detectChanges();
    const banner = text(fixture, '.mechBanner');
    expect(banner).toHaveLength(1);
    expect(banner[0]).not.toContain('0 things');
    fixture.destroy();
  });

  it('keeps folded sections folded in the next mode’s panel', async () => {
    const first = await createPanel(TEMPLATE_LINKAGES['4-Bar'], true);
    (first.fixture.nativeElement.querySelector('.sectionHeader') as HTMLButtonElement).click();
    first.fixture.detectChanges();
    expect(first.fixture.nativeElement.querySelector('.factList')).toBeNull();
    const state = TestBed.inject(MechanismPanelStateService);
    // A mode switch mounts a new panel; the choice lives in the root service.
    const second = TestBed.createComponent(MechanismPanelComponent);
    second.detectChanges();
    expect(second.nativeElement.querySelector('.factList')).toBeNull();
    expect(state.overviewOpen()).toBe(false);
    state.overviewOpen.set(true);
    first.fixture.destroy();
    second.destroy();
  });

  it('links the input joint to its panel and only reads the speed', async () => {
    const opened: unknown[] = [];
    TestBed.overrideProvider(PART_LINK_TARGET, {
      useValue: { point: () => undefined, open: (part: unknown) => opened.push(part) },
    });
    const { fixture, data } = await createPanel(TEMPLATE_LINKAGES['4-Bar'], true);
    const driven = data.service.joints.find(
      (joint): joint is RealJoint => joint instanceof RealJoint && joint.input
    )!;
    const labels = text(fixture, '.fact .factLabel');
    const facts = [...fixture.nativeElement.querySelectorAll('.fact')] as HTMLElement[];
    const inputJoint = facts[labels.indexOf('Input joint')];
    (inputJoint.querySelector('part-link button') as HTMLButtonElement).click();
    expect(opened).toEqual([driven]);
    // Click to edit: the speed is a fact here, changed in the joint's panel.
    expect(facts[labels.indexOf('Input speed')].querySelector('input, button')).toBeNull();
    fixture.destroy();
  });
});
