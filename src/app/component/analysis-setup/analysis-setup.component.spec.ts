// @vitest-environment jsdom
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { MechanismService } from '../../services/mechanism.service';
import { ActiveObjService } from '../../services/active-obj.service';
import { SettingsService } from '../../services/settings.service';
import { SelectedTabService, TabID } from '../../selected-tab.service';
import { SetupIssue } from '../../model/mechanism/setup-issue';
import { RevJoint } from '../../model/joint';
import { jointRef, prose } from '../../model/prose';
import { PART_LINK_TARGET } from '../BLOCKS/part-link/part-link-target';
import { AnalysisSetupComponent } from './analysis-setup.component';

interface SetupState {
  /** What the mechanism still has in the way. Empty means ready. */
  issues?: SetupIssue[];
  /** What force analysis still wants, as `forceSetupIssues` returns it. */
  force?: SetupIssue[];
}

const blocker = (title: string, fixes = [prose`Delete a link`]): SetupIssue => ({
  kind: 'unsolvable',
  severity: 'blocker',
  title,
  summary: prose`Something about the drawing.`,
  explain: 'The rule behind it.',
  fixes,
});

/**
 * The drawer over a stubbed drawing. Only the questions the template asks are
 * answered: the readiness rules themselves are the model's specs, not this
 * one's, and what is being checked here is what the drawer does with them.
 */
async function createSetup(mode: 'kinematic' | 'force', tab: TabID, state: SetupState = {}) {
  const issues = state.issues ?? [];
  const force = state.force ?? [];
  const blockers = issues.filter((issue) => issue.severity === 'blocker').length;
  const mechanism = {
    links: [],
    joints: [],
    onMechUpdateState: new BehaviorSubject(0),
    readinessOfEachMechanism: () => [{ id: 'M1', checks: issues }],
    unassignedReports: () => [],
    forceSetupIssues: () => force,
    forceSetupIssuesNow: () => force,
    forceAnalysisReady: () => force.every((issue) => issue.severity !== 'blocker'),
    forceAnalysisReadyNow: () => force.every((issue) => issue.severity !== 'blocker'),
    oneValidMechanismExists: () => blockers === 0,
    blockerCount: () => blockers,
    bodyLabel: () => '',
    cylinderAt: () => undefined,
  } as unknown as MechanismService;

  const setTab = vi.fn();
  const tabs = { getCurrentTab: () => tab, setTab } as unknown as SelectedTabService;
  const target = { point: vi.fn(), open: vi.fn() };

  await TestBed.configureTestingModule({
    imports: [AnalysisSetupComponent],
    providers: [
      { provide: MechanismService, useValue: mechanism },
      { provide: ActiveObjService, useValue: new ActiveObjService() },
      { provide: SettingsService, useValue: new SettingsService() },
      { provide: SelectedTabService, useValue: tabs },
      { provide: PART_LINK_TARGET, useValue: target },
    ],
    schemas: [NO_ERRORS_SCHEMA],
  }).compileComponents();

  const fixture: ComponentFixture<AnalysisSetupComponent> =
    TestBed.createComponent(AnalysisSetupComponent);
  fixture.componentRef.setInput('mode', mode);
  fixture.detectChanges();
  return { fixture, setTab, target };
}

function enterButton(fixture: ComponentFixture<AnalysisSetupComponent>): HTMLButtonElement | null {
  return fixture.nativeElement.querySelector('.enterButton button');
}

describe('AnalysisSetupComponent way in', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('offers the mode it is about once nothing is in the way', async () => {
    const { fixture, setTab } = await createSetup('kinematic', TabID.EDIT);

    enterButton(fixture)!.click();
    expect(setTab).toHaveBeenCalledWith(TabID.ANALYZE);
    fixture.destroy();
  });

  it('offers no way in while a blocker stands', async () => {
    const { fixture } = await createSetup('kinematic', TabID.EDIT, {
      issues: [blocker('No input is set')],
    });

    expect(enterButton(fixture)).toBeNull();
    fixture.destroy();
  });

  it('asks the force question in the force drawer, not the kinematic one', async () => {
    // Kinematically ready and force-unready at once: the drawing runs, but
    // nothing loads it, so the force drawer must not offer its mode.
    const { fixture } = await createSetup('force', TabID.EDIT, {
      force: [blocker('Nothing loads the mechanism')],
    });

    expect(enterButton(fixture)).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('issue-block')).toHaveLength(1);
    fixture.destroy();
  });

  it('shows a ready force section with the way in under it', async () => {
    const { fixture, setTab } = await createSetup('force', TabID.ANALYZE);

    expect(fixture.nativeElement.querySelector('issue-block')).toBeNull();
    enterButton(fixture)!.click();
    expect(setTab).toHaveBeenCalledWith(TabID.FORCE);
    fixture.destroy();
  });

  it('does not offer a way into the mode the reader is already in', async () => {
    const { fixture } = await createSetup('kinematic', TabID.ANALYZE);

    expect(enterButton(fixture)).toBeNull();
    fixture.destroy();
  });
});

describe('AnalysisSetupComponent issues', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('keeps the fixes shut when a section lists several issues', async () => {
    const { fixture } = await createSetup('kinematic', TabID.EDIT, {
      issues: [blocker('No input is set'), blocker('Slider D has no slot')],
    });
    const issue: HTMLElement = fixture.nativeElement.querySelector('issue-block');
    expect(issue.querySelector('.issuePanel')).toBeNull();

    (issue.querySelector('.issueToggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(issue.querySelector('.issuePanel')).not.toBeNull();
    fixture.destroy();
  });

  it('opens the fixes of an issue alone in its section, and still folds them', async () => {
    const { fixture } = await createSetup('kinematic', TabID.EDIT, {
      issues: [blocker('No input is set')],
    });
    const issue: HTMLElement = fixture.nativeElement.querySelector('issue-block');
    expect(issue.querySelector('.issuePanel')).not.toBeNull();

    (issue.querySelector('.issueToggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(issue.querySelector('.issuePanel')).toBeNull();
    fixture.destroy();
  });

  it('draws a part the text names as a link to it', async () => {
    const c = new RevJoint('C', 0, 0);
    const { fixture, target } = await createSetup('kinematic', TabID.EDIT, {
      issues: [blocker("Joint C can't be the input", [prose`Set ${jointRef(c)} to Revolute`])],
    });
    // Alone in its section, so its fixes are already open.
    const link: HTMLButtonElement = fixture.nativeElement.querySelector(
      'issue-block part-link button'
    );
    link.dispatchEvent(new Event('pointerenter'));
    expect(target.point).toHaveBeenCalledWith(c);
    link.click();
    expect(target.open).toHaveBeenCalledWith(c);
    fixture.destroy();
  });

  it('folds a section with issues', async () => {
    const { fixture } = await createSetup('kinematic', TabID.EDIT, {
      issues: [blocker('No input is set')],
    });
    (fixture.nativeElement.querySelector('.sectionHeader') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('issue-block')).toBeNull();
    fixture.destroy();
  });
});
