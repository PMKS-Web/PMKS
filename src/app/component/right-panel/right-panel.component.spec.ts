import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Coord } from '../../model/coord';
import { RevJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { MechanismService } from '../../services/mechanism.service';
import { TutorialService } from '../../services/tutorial.service';
import { RightPanelComponent } from './right-panel.component';

/**
 * The right drawer shows one card at a time: when Settings (or Help, Export,
 * Analysis Setup, or Debug) opens over an active tutorial, the tutorial tucks
 * away without losing its place and returns automatically when that page closes
 * (issue #407).
 */
describe('RightPanelComponent tutorial vs drawer pages', () => {
  let fixture: ComponentFixture<RightPanelComponent>;
  let panel: RightPanelComponent;
  let tutorial: TutorialService;
  let mechanism: MechanismService;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RightPanelComponent],
      providers: [provideNoopAnimations()],
    }).compileComponents();

    RightPanelComponent.isOpen = false;
    RightPanelComponent.openTab = 0;
    tutorial = TestBed.inject(TutorialService);
    mechanism = TestBed.inject(MechanismService);
    fixture = TestBed.createComponent(RightPanelComponent);
    panel = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    RightPanelComponent.isOpen = false;
    RightPanelComponent.openTab = 0;
  });

  it('hides the tutorial while Settings is open and restores it when Settings closes', () => {
    tutorial.start();
    const a = new RevJoint('A', 0, 0);
    const b = new RevJoint('B', 2, 0);
    const link = new RealLink('AB', [a, b], 1, 1, new Coord(1, 0));
    a.links.push(link);
    b.links.push(link);
    a.connectedJoints.push(b);
    b.connectedJoints.push(a);
    mechanism.joints.push(a, b);
    mechanism.links.push(link);
    tutorial.viewedStep = 2;
    fixture.detectChanges();

    expect(panel.frameOpen()).toBe(true);
    expect(panel.tutorialShowing()).toBe(true);
    expect(el().querySelector('.tutorialSlot')).not.toBeNull();
    expect(el().querySelector('.drawerPage')).toBeNull();
    expect(tutorial.onScreen).toBe(true);
    expect(tutorial.resumeVisible()).toBe(false);

    // Opening Settings replaces the tutorial card without exiting it.
    RightPanelComponent.tabClicked(1);
    fixture.detectChanges();

    expect(panel.frameOpen()).toBe(true);
    expect(panel.tutorialActive()).toBe(true);
    expect(panel.tutorialShowing()).toBe(false);
    expect(el().querySelector('.tutorialSlot')).toBeNull();
    expect(el().querySelector('.drawerPage app-settings-panel')).not.toBeNull();
    expect(tutorial.exited).toBe(false);
    expect(tutorial.onScreen).toBe(true);
    expect(tutorial.resumeVisible()).toBe(false);

    // Closing Settings brings the tutorial card back with its progress intact.
    panel.close();
    fixture.detectChanges();

    expect(panel.frameOpen()).toBe(true);
    expect(panel.tutorialShowing()).toBe(true);
    expect(el().querySelector('.tutorialSlot')).not.toBeNull();
    expect(el().querySelector('.drawerPage')).toBeNull();
    expect(tutorial.viewedStep).toBe(2);
    expect(tutorial.step()).toBe(2);
  });

  it('restores the tutorial on Escape without exiting the tutorial', () => {
    tutorial.start();
    RightPanelComponent.tabClicked(1);
    fixture.detectChanges();

    expect(el().querySelector('.drawerPage app-settings-panel')).not.toBeNull();
    expect(el().querySelector('.tutorialSlot')).toBeNull();

    // First Escape closes Settings and reveals the tutorial again.
    panel.onEscape();
    fixture.detectChanges();

    expect(RightPanelComponent.isOpen).toBe(false);
    expect(tutorial.exited).toBe(false);
    expect(el().querySelector('.tutorialSlot')).not.toBeNull();
    expect(el().querySelector('.drawerPage')).toBeNull();

    // Second Escape leaves the tutorial alone.
    panel.onEscape();
    fixture.detectChanges();

    expect(tutorial.exited).toBe(false);
    expect(el().querySelector('.tutorialSlot')).not.toBeNull();
  });

  it('hides the tutorial for other drawer tabs and resets wide width when Debug closes', () => {
    vi.spyOn(panel, 'debugGetGridState').mockReturnValue('0');
    vi.spyOn(panel, 'debugGetLinkState').mockReturnValue('0');
    vi.spyOn(panel, 'debugGetJointState').mockReturnValue('0');
    vi.spyOn(panel, 'debugGetForceState').mockReturnValue('0');
    tutorial.start();
    fixture.detectChanges();

    for (const tab of [
      3,
      RightPanelComponent.KINEMATIC_SETUP_TAB,
      RightPanelComponent.EXPORT_TAB,
    ]) {
      RightPanelComponent.insistOn(tab);
      fixture.detectChanges();
      expect(el().querySelector('.tutorialSlot')).toBeNull();
      expect(el().querySelector('.drawerPage')).not.toBeNull();
      expect(panel.drawerWidthClass()).toBe('base');
    }

    RightPanelComponent.tabClicked(4);
    fixture.detectChanges();
    expect(panel.drawerWidthClass()).toBe('wide');
    expect(el().querySelector('.tutorialSlot')).toBeNull();

    panel.close();
    fixture.detectChanges();
    expect(panel.drawerWidthClass()).toBe('base');
    expect(el().querySelector('.tutorialSlot')).not.toBeNull();
  });

  it('dismisses an open drawer when the user explicitly starts or resumes the tutorial', () => {
    RightPanelComponent.tabClicked(1);
    fixture.detectChanges();
    expect(el().querySelector('.drawerPage app-settings-panel')).not.toBeNull();

    tutorial.start();
    fixture.detectChanges();

    expect(RightPanelComponent.isOpen).toBe(false);
    expect(el().querySelector('.drawerPage')).toBeNull();
    expect(el().querySelector('.tutorialSlot')).not.toBeNull();
  });

  it('closes the frame and allows Resume when the tutorial is exited', () => {
    tutorial.start();
    fixture.detectChanges();
    expect(tutorial.onScreen).toBe(true);

    tutorial.exit();
    fixture.detectChanges();

    expect(panel.frameOpen()).toBe(false);
    expect(tutorial.onScreen).toBe(false);
    expect(tutorial.resumeVisible()).toBe(true);
  });
});
