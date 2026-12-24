// @vitest-environment jsdom
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { RadioComponent } from './radio.component';

/**
 * A panel freezes a pick-one by disabling its form control, as it does a field.
 * The Reference Frame of a force at a paused mid-cycle pose is the case that
 * was reported: the control was frozen, the pill still drew live and took the
 * press, and the frame did not change.
 */
@Component({
  imports: [RadioComponent],
  // Checked on every pass, as the panels that host the block are: disabling a
  // control marks nothing dirty.
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <radio-block [formGroup]="form" _formControl="isGlobal" option1="Link" option2="Grid"
      >Reference Frame</radio-block
    >
  `,
})
class Host {
  readonly form = new FormGroup({ isGlobal: new FormControl('0') });
}

describe('RadioComponent', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const buttons = () =>
    [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('segmented-block button'),
    ] as HTMLButtonElement[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, Host],
    }).compileComponents();
    TestBed.inject(MatIconRegistry).addSvgIconLiteral(
      'help_outline',
      TestBed.inject(DomSanitizer).bypassSecurityTrustHtml('<svg></svg>')
    );
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('takes a choice while its control is live', () => {
    buttons()[1].click();
    fixture.detectChanges();
    expect(host.form.controls.isGlobal.value).toBe('1');
  });

  it('draws as refused, and takes no choice, while its control is disabled', () => {
    host.form.controls.isGlobal.disable({ emitEvent: false });
    fixture.detectChanges();
    expect(buttons().every((button) => button.disabled)).toBe(true);
    buttons()[1].click();
    fixture.detectChanges();
    expect(host.form.controls.isGlobal.value).toBe('0');
  });
});
