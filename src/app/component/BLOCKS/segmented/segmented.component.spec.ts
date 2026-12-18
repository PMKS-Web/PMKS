// @vitest-environment jsdom
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { SegmentedComponent } from './segmented.component';

/**
 * The states a joint's type needs from the one pick-one control: a grayed
 * option that refuses the press, no choice at all for a group that disagrees,
 * and a reason that never lies over the option it is not about.
 */
@Component({
  imports: [SegmentedComponent],
  template: `
    <segmented-block
      [options]="options()"
      [selected]="selected()"
      (selectedChange)="picked.push($event)"
      [disabledAt]="disabledAt()"
      [reasons]="reasons()"
      [wrap]="wrap()"
    ></segmented-block>
  `,
})
class Host {
  readonly options = signal(['Revolute', 'Prismatic', 'Pin-in-slot', 'Welded']);
  readonly wrap = signal(true);
  readonly selected = signal(0);
  readonly disabledAt = signal<number[]>([]);
  readonly reasons = signal<(string | undefined)[]>([]);
  readonly picked: number[] = [];
}

const WELD_REFUSAL = 'A weld fuses the links that meet at a joint, and only one meets here.';

describe('SegmentedComponent', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const root = () => fixture.nativeElement as HTMLElement;
  const buttons = () => [...root().querySelectorAll('button')] as HTMLButtonElement[];
  /** Which side of the control each option opens its reason on. */
  const sides = () =>
    fixture.debugElement
      .queryAll(By.css('.cell'))
      .map((cell) => cell.injector.get(MatTooltip).position);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, Host],
    }).compileComponents();
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
  });

  it('refuses a press on a grayed option and on the chosen one, and passes on the rest', () => {
    host.disabledAt.set([3]);
    fixture.detectChanges();

    buttons()[3].click();
    buttons()[0].click();
    buttons()[1].click();

    expect(host.picked).toEqual([1]);
  });

  it('chooses nothing at -1', () => {
    host.selected.set(-1);
    fixture.detectChanges();
    expect(buttons().filter((one) => one.getAttribute('aria-pressed') === 'true')).toEqual([]);

    host.selected.set(2);
    fixture.detectChanges();
    expect(buttons()[2].getAttribute('aria-pressed')).toBe('true');
  });

  /**
   * A reason opens on the far side of the row it belongs to, so that it never
   * lies over one of the options. Reported on the bottom row, where a reason
   * that opened above covered the top row and took the press meant for it.
   */
  it('opens a reason above the top row and below every row under it', () => {
    fixture.detectChanges();
    // Every option, not only a grayed one: the side is the row's, and which
    // options are grayed is a different question that changes as a joint does.
    expect(sides()).toEqual(['above', 'above', 'below', 'below']);

    host.disabledAt.set([1, 3]);
    host.reasons.set([undefined, WELD_REFUSAL, undefined, WELD_REFUSAL]);
    fixture.detectChanges();
    expect(sides()).toEqual(['above', 'above', 'below', 'below']);
  });

  it('puts an odd option on the last row, and leaves one row alone', () => {
    // Five wrapped: two rows of two and a row of one, which is still under the
    // top row.
    host.options.set(['One', 'Two', 'Three', 'Four', 'Five']);
    fixture.detectChanges();
    expect(sides()).toEqual(['above', 'above', 'below', 'below', 'below']);

    // A single row has nothing above it to cover, so it keeps what every
    // unwrapped control has always done.
    host.wrap.set(false);
    fixture.detectChanges();
    expect(sides()).toEqual(['above', 'above', 'above', 'above', 'above']);

    // One option, wrapped: a row by itself, and the top one.
    host.options.set(['Only']);
    host.wrap.set(true);
    fixture.detectChanges();
    expect(sides()).toEqual(['above']);
  });

  /**
   * The other half: a reason that does end up over an option -- Material flips
   * a tooltip that has no room on the side it asked for -- still cannot take
   * the press, because the panel it is drawn in lets the pointer through.
   */
  it('draws its reasons in a panel that takes no pointer events', () => {
    host.disabledAt.set([3]);
    host.reasons.set([undefined, undefined, undefined, WELD_REFUSAL]);
    fixture.detectChanges();

    const tooltip = fixture.debugElement.queryAll(By.css('.cell'))[3].injector.get(MatTooltip);
    tooltip.show(0);
    fixture.detectChanges();
    const panel = document.querySelector('.mat-mdc-tooltip-panel');
    expect(panel?.classList.contains('mat-mdc-tooltip-panel-non-interactive')).toBe(true);
    tooltip.hide(0);
  });
});
