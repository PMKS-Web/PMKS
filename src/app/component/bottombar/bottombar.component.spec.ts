// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { BottombarComponent } from './bottombar.component';
import { ActiveObjService } from '../../services/active-obj.service';
import { MechanismService } from '../../services/mechanism.service';
import { SettingsService } from '../../services/settings.service';
import { SvgGridService } from '../../services/svg-grid.service';
import { Coord } from '../../model/coord';
import { RealLink } from '../../model/link';
import { MODEL_SCALE } from '../../model/render-scale';
import { LengthUnit } from '../../model/utils';
import { RightPanelComponent } from '../right-panel/right-panel.component';
import { SettingsFocusService } from '../../services/settings-focus.service';

// Found by building a linkage with a real mouse rather than with dispatched
// events: the very first bar anybody draws is not grounded, mobility is not a
// number until something is, and the bottom bar was printing the NaN it got.

describe('the mobility readout', () => {
  let component: BottombarComponent;
  let mechanism: MechanismService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [BottombarComponent] });
    component = TestBed.createComponent(BottombarComponent).componentInstance;
    mechanism = TestBed.inject(MechanismService);
  });

  // MechanismService is a root singleton and its `mechanisms` array outlives a
  // TestBed, so put back whatever was there: a spec that leaves it truncated
  // fails a completely unrelated file later in the run.
  let original: unknown[];
  beforeEach(() => {
    original = [...(mechanism.mechanisms as unknown as unknown[])];
  });
  afterEach(() => {
    (mechanism.mechanisms as unknown as unknown[]).length = 0;
    (mechanism.mechanisms as unknown as unknown[]).push(...original);
  });

  const withDof = (dof: number) => {
    (mechanism.mechanisms as unknown as { dof: number }[])[0] = { dof };
  };

  it('shows a dash before there is any mechanism at all', () => {
    // A freshly opened app has no entry in `mechanisms` yet, and the template
    // used to reach straight through it for `.dof`.
    (mechanism.mechanisms as unknown as unknown[]).length = 0;
    expect(component.degreesOfFreedom).toBe('—');
  });

  it('clears a stale cursor reading when the model unit changes', () => {
    const settings = TestBed.inject(SettingsService);
    const grid = TestBed.inject(SvgGridService);
    settings.lengthUnit.next(LengthUnit.CM);
    grid.cursorAt = { x: 330, y: 366 };
    expect(component.cursor).toBe('1.65 cm, 1.83 cm');
    settings.lengthUnit.next(LengthUnit.INCH);
    expect(component.cursor).toBe('');
    settings.lengthUnit.next(LengthUnit.CM);
  });

  // A dash rather than NaN when nothing is grounded. Zero is a real answer --
  // an over-constrained linkage -- and must not be swallowed by a falsy check;
  // so is a negative one, which is how an over-constrained mechanism reads
  // before the rigid-body grouping gets to it.
  it.each([
    [NaN, '—'],
    [1, '1'],
    [0, '0'],
    [-1, '-1'],
  ])('reads %s degrees of freedom as %s', (dof, shown) => {
    withDof(dof);
    expect(component.degreesOfFreedom).toBe(shown);
  });
});

// The strip names a held body, and it named it by its link id -- which is the
// letters of its joints. That is a fine key and a poor name for a cylinder
// member: the barrel's id holds the buried end nothing draws, and both members
// have panels and menus that call them Barrel AC and Rod CB (decision S10). One
// label, so the three cannot disagree.
describe('what the strip calls a body holding a value', () => {
  let component: BottombarComponent;
  let mechanism: MechanismService;
  let active: ActiveObjService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [BottombarComponent] });
    component = TestBed.createComponent(BottombarComponent).componentInstance;
    mechanism = TestBed.inject(MechanismService);
    active = TestBed.inject(ActiveObjService);
    mechanism.resetMechanism();
  });
  afterEach(() => mechanism.resetMechanism());

  it('calls a cylinder member by its own name', () => {
    mechanism.createCylinderFrom(new Coord(0, 0), new Coord(6 * MODEL_SCALE, 0));
    mechanism.finishStructuralEdit(true);
    const ram = mechanism.sealedStructures()[0];
    const rod = ram.rod as RealLink;
    rod.hold = 'length';
    active.updateSelectedObj(rod);

    expect(component.status).toContain(mechanism.bodyLabel(rod));
    // And not the id, which names a joint the reader was never shown.
    expect(component.status).not.toContain(`Link ${rod.id}`);
  });
});

describe('the units readout', () => {
  afterEach(() => {
    RightPanelComponent.isOpen = false;
    RightPanelComponent.openTab = 0;
  });

  it('opens Settings at its unit choices when clicked', () => {
    TestBed.configureTestingModule({ imports: [BottombarComponent] });
    const fixture = TestBed.createComponent(BottombarComponent);
    fixture.detectChanges();
    const focus = TestBed.inject(SettingsFocusService);

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button.units')!
      .click();

    expect(RightPanelComponent.isOpen).toBe(true);
    expect(RightPanelComponent.openTab).toBe(1);
    expect(focus.unitsWanted()).toBe(true);
  });

  it('leaves Settings open when it is already showing', () => {
    TestBed.configureTestingModule({ imports: [BottombarComponent] });
    const fixture = TestBed.createComponent(BottombarComponent);
    RightPanelComponent.isOpen = true;
    RightPanelComponent.openTab = 1;

    fixture.componentInstance.openUnitSettings();

    expect(RightPanelComponent.isOpen).toBe(true);
    expect(RightPanelComponent.openTab).toBe(1);
  });
});
