import { Component, ElementRef, EventEmitter, Input, Output, viewChild } from '@angular/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { selectAll } from '../select-all';

/**
 * A bare field with a derived-vs-typed marker, and nothing else.
 *
 * It renders the same `#input-block` / `customInputForm` structure as
 * input-block, so every style, focus animation and behavior of the app's
 * fields applies to it by construction — it *is* one of them, minus the
 * label row, plus the state suffix: a hollow dot for a value that follows
 * the shape, a filled one with a clear for a value somebody typed.
 *
 * Exists because the center-of-mass pair needs the marker inside each field
 * and the shared dual-input could not take it without a template rework;
 * this is the smaller honest component.
 */
@Component({
  selector: 'state-input',
  standalone: true,
  imports: [ReactiveFormsModule, MatFormField, MatInput, MatSuffix],
  template: `
    <div id="input-block" class="state-input-host">
      <div class="row" [formGroup]="formGroup">
        <mat-form-field
          class="customInputForm"
          (click)="selectAll(field)"
          (mouseenter)="hovered.emit(true)"
          (mouseleave)="hovered.emit(false)"
        >
          <input
            matInput
            class="customInput"
            spellcheck="false"
            type="text"
            #field
            (keyup.enter)="field.blur()"
            [formControlName]="_formControl"
          />
          @if (state !== 'none') {
            <span matTextSuffix class="state-suffix">
              <span class="state-dot" [class.filled]="state === 'custom'"></span>
              @if (state === 'custom') {
                <button
                  type="button"
                  class="state-clear"
                  [title]="clearTitle"
                  (click)="cleared.emit(); $event.stopPropagation()"
                >
                  <!-- Drawn, not typed: the ✕ glyph sat on whatever baseline the
                       reader's font gave it, low in its circle on some machines. -->
                  <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                    <path
                      d="M1 1l6 6M7 1L1 7"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                    />
                  </svg>
                </button>
              }
            </span>
          }
        </mat-form-field>
      </div>
    </div>
  `,
  styleUrl: './state-input.component.scss',
})
export class StateInputComponent {
  readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  /**
   * A click selects the whole value — including a second click on a field
   * that already has focus, which `select()` alone loses to the caret the
   * browser places afterwards (`BLOCKS/select-all.ts`).
   */
  protected readonly selectAll = selectAll;

  @Input() formGroup!: FormGroup;
  @Input() _formControl!: string;
  @Input() state: 'none' | 'auto' | 'custom' = 'none';
  @Input() clearTitle = 'Back to the shape';
  @Output() cleared = new EventEmitter<void>();
  /** Fires on pointer enter/leave, for panels that preview on the grid. */
  @Output() hovered = new EventEmitter<boolean>();
}
