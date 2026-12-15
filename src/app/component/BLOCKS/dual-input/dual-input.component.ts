import { SignKeyDirective } from '../../number-keys/number-keys.component';
import { NumberDragDirective } from '../../../directives/number-drag.directive';
import {
  booleanAttribute,
  Component,
  Input,
  ChangeDetectionStrategy,
  input,
  output,
} from '@angular/core';
import { FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { MatFormField, MatSuffix } from '@angular/material/form-field';
import { FieldLockComponent } from '../field-lock/field-lock.component';
import { MatInput } from '@angular/material/input';
import { FieldOverlay } from '../field-overlay';
import { selectAll } from '../select-all';

let nextInputId = 0;

@Component({
  selector: 'dual-input-block',
  templateUrl: './dual-input.component.html',
  styleUrls: ['./dual-input.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    NumberDragDirective,
    SignKeyDirective,
    MatIcon,
    MatTooltip,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatSuffix,
    MatInput,
    FieldLockComponent,
  ],
})
export class DualInputComponent {
  /**
   * A click selects the whole value — including a second click on a field
   * that already has focus, which `select()` alone loses to the caret the
   * browser places afterwards (`BLOCKS/select-all.ts`).
   */
  protected readonly selectAll = selectAll;

  protected readonly labelId = `pmks-dual-input-label-${nextInputId++}`;

  /** Speak the quantity, including where the compact caption is only a glyph. */
  protected fieldName(label: string): string {
    const names: Record<string, string> = {
      L: 'Length',
      D: 'Distance',
      Dist: 'Distance',
      M: 'Magnitude',
      '⊾': 'Angle',
      '∠': 'Angle',
    };
    return names[label] ?? label;
  }

  readonly tooltip = input.required<string>();
  readonly formControl1 = input.required<string>();
  readonly emphasis1 = input<'action' | 'reading'>();
  readonly label1 = input<string>('X');
  readonly label2 = input<string>('Y');
  readonly formControl2 = input.required<string>();
  readonly formGroup = input.required<FormGroup>();
  /** Optional mixed-value copy and test hooks for bulk-edit forms. */
  readonly placeholder1 = input<string>('');
  readonly placeholder2 = input<string>('');
  readonly dataField1 = input<string>();
  readonly dataField2 = input<string>();
  /** Non-negative quantities (distance, magnitude, length) omit the phone +/- sign key. */
  readonly unsigned1 = input<boolean, unknown>(false, { transform: booleanAttribute });
  readonly unsigned2 = input<boolean, unknown>(false, { transform: booleanAttribute });
  @Input() formSubGroup: string | undefined;
  /**
   * Drop the label/help header row: for a pair whose caption is provided by
   * the row above it (the mass panel's Center of Mass row owns the frame
   * picker, so the pair beneath carries only the fields).
   */
  readonly noHeader = input<boolean, unknown>(false, { transform: booleanAttribute });
  /**
   * An icon in place of the first field's word, for a pair too narrow to
   * spend room on one: Distance to Joints, where "Dist" took the width the
   * unit needed. `label1` stays the field's spoken name.
   */
  readonly icon1 = input<string>();

  /**
   * The help, on the captions themselves when the first one is an icon: a
   * glyph says less than a word, so pointing at it is where the explanation
   * belongs, and a row headed by its own caption has no header to hold one.
   */
  protected captionHelp(): string {
    return this.icon1() && !this.disabled() ? this.tooltip() : '';
  }

  readonly disabled = input<boolean>(false);
  /**
   * A Lock holds the first or the second value: its field wears the blue
   * padlock, which points at the title bar's Lock when pressed. A force's
   * direction is locked and its magnitude is not, so the two are separate.
   */
  readonly locked1 = input<boolean>(false);
  readonly locked2 = input<boolean>(false);
  /** The part whose Lock it is, when it is not the selected one (see `field-lock`). */
  readonly lockedBy = input<string | undefined>(undefined);
  readonly field1Entry = output<number>();
  readonly field2Entry = output<number>();
  readonly emitterOutputID = input<number>(-2);

  /**
   * One per field, shared with the other three field blocks.
   *
   * This block used to mutate four booleans straight from the template and
   * emit only on a change -- the bug `FieldOverlay` describes, where a
   * dimension the canvas dropped on a committed edit never came back because
   * pointing at the same field again was a no-change.
   */
  private readonly overlays = [
    new FieldOverlay<number>(
      (value) => this.field1Entry.emit(value),
      () => this.emitterOutputID(),
      () => -2,
      () => !this.disabled()
    ),
    new FieldOverlay<number>(
      (value) => this.field2Entry.emit(value),
      () => this.emitterOutputID(),
      () => -2,
      () => !this.disabled()
    ),
  ];

  protected hover(field: 1 | 2, over: boolean): void {
    this.overlays[field - 1].hover(over);
  }

  protected focus(field: 1 | 2, focused: boolean): void {
    this.overlays[field - 1].focus(focused);
  }
}
