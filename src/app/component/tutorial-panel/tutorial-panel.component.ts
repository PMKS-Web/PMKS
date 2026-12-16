import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DoCheck,
  inject,
  signal,
} from '@angular/core';
import { ViewportService } from '../../services/viewport.service';
import { SelectedTabService } from '../../selected-tab.service';
import { animate, style, transition, trigger } from '@angular/animations';
import { FormControl, FormGroup } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { formatReading } from '../../model/analysis-series';
import { AnalysisCompareService } from '../../services/analysis-compare.service';
import type { Lesson } from '../../model/tutorials/lesson';
import { TutorialService } from '../../services/tutorial.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { NotificationService } from '../../services/notification.service';
import { ActionCardComponent } from '../BLOCKS/action-card/action-card.component';
import { BackLinkComponent } from '../BLOCKS/back-link/back-link.component';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';
import { PanelNoticeComponent } from '../BLOCKS/panel-notice/panel-notice.component';
import { ToggleComponent } from '../BLOCKS/toggle/toggle.component';
import { TemplatesComponent } from '../MODALS/templates/templates.component';
import { RightPanelComponent } from '../right-panel/right-panel.component';
import { TutorialPreviewComponent } from '../tutorial-preview/tutorial-preview.component';

/**
 * The tutorial card, as a drawer page: one lesson, one step at a time.
 *
 * In the drawer rather than the left column because the left column is that
 * mode's own panel -- it says what the selected part is, and the steps point
 * at it. Everything the card says is read from `TutorialService`; the card
 * owns only the pause before a finished step moves on.
 */
@Component({
  selector: 'app-tutorial-panel',
  templateUrl: './tutorial-panel.component.html',
  styleUrls: ['./tutorial-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  animations: [
    // The step that arrives comes in from the side it came from, so moving on
    // reads as a movement rather than the words silently changing.
    trigger('stepSwap', [
      transition(':increment', arrive(26)),
      transition(':decrement', arrive(-26)),
    ]),
  ],
  imports: [
    MatIcon,
    MatButton,
    MatTooltip,
    ButtonComponent,
    ToggleComponent,
    PanelNoticeComponent,
    CloseButtonComponent,
    BackLinkComponent,
    ActionCardComponent,
    TutorialPreviewComponent,
  ],
})
export class TutorialPanelComponent implements DoCheck {
  /** Long enough to see the tick land and read the step's last line. */
  private static readonly SETTLE_MS = 2000;
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly notify = inject(NotificationService);
  private pending?: { page: number; timer: ReturnType<typeof setTimeout> };

  protected readonly tutorial = inject(TutorialService);
  protected readonly entry = inject(TutorialEntryService);
  private readonly comparison = inject(AnalysisCompareService);
  private readonly catalog = inject(TutorialLessonsService);
  protected readonly viewport = inject(ViewportService);
  protected readonly tabs = inject(SelectedTabService);
  private readonly foldOverride = signal<'folded' | 'expanded' | null>(null);
  protected readonly details = signal(false);
  private lastStep?: number;
  private lastSheetHeight = this.tabs.sheetHeight();

  protected get setupOpen(): boolean {
    return RightPanelComponent.isOpen;
  }

  protected get foldedOnPhone(): boolean {
    if (!this.viewport.isPhone() || this.tutorial.onSummary()) return false;
    const override = this.foldOverride();
    if (override === 'folded') return true;
    if (override === 'expanded') return false;
    return this.tabs.sheetHeight() !== 'small' && !this.setupOpen;
  }

  protected readonly foldedRingCircumference = 2 * Math.PI * 8;

  protected toggleFold(): void {
    this.optionsOpen.set(false);
    this.details.set(false);
    const next = this.foldedOnPhone ? 'expanded' : 'folded';
    if (next === 'expanded' && !this.setupOpen && this.tabs.sheetHeight() === 'full') {
      this.tabs.sheetHeight.set('half');
      this.lastSheetHeight = 'half';
    }
    this.foldOverride.set(next);
  }

  protected readonly round = Math.round;
  protected readonly optionsOpen = signal(false);
  protected readonly preferences = new FormGroup({
    autoAdvance: new FormControl(this.tutorial.autoAdvance(), { nonNullable: true }),
  });

  constructor() {
    this.destroy.onDestroy(() => this.cancelAdvance());
    this.preferences.controls.autoAdvance.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((enabled) => this.tutorial.setAutoAdvance(enabled));
  }

  /**
   * Ask the drawing whether the step has changed, once per cycle. An edit ends
   * in `updateMechanism`, which publishes on nothing the card could listen to;
   * change detection runs after every gesture that could move the tutorial on.
   */
  ngDoCheck(): void {
    this.tutorial.noticeStep();
    const sheetHeight = this.tabs.sheetHeight();
    if (sheetHeight !== this.lastSheetHeight) {
      this.lastSheetHeight = sheetHeight;
      this.foldOverride.set(null);
      if (sheetHeight !== 'small') {
        this.details.set(false);
        this.optionsOpen.set(false);
      }
    }
    if (this.lastStep !== this.tutorial.viewedStep) {
      this.lastStep = this.tutorial.viewedStep;
      this.foldOverride.set(null);
      this.details.set(false);
      this.optionsOpen.set(false);
    }
    this.scheduleAdvance();
  }

  protected get lesson(): Lesson {
    return this.tutorial.lesson;
  }

  /** How far through the lesson the drawing is, as a fraction of its steps. */
  protected get progress(): number {
    const count = this.tutorial.stepCount();
    const done = Math.min(this.tutorial.step() - 1, count);
    return count ? done / count : 0;
  }

  protected get stepLabel(): string {
    if (this.tutorial.onSummary()) return 'Complete';
    return `Step ${this.tutorial.viewedStep} of ${this.tutorial.stepCount()}`;
  }

  protected get compactStepCounter(): string {
    return `${this.tutorial.viewedStep} of ${this.tutorial.stepCount()}`;
  }

  protected get stepCopy() {
    return this.lesson.steps[this.tutorial.viewedStep - 1];
  }

  protected get readings() {
    const peaks = this.tutorial.torqueComparison();
    if (peaks) {
      return {
        title: 'Peak input torque',
        unit: 'N·cm',
        firstLabel: '1 N load',
        first: formatReading(peaks.first),
        secondLabel: '2 N load',
        second: peaks.second === undefined ? undefined : formatReading(peaks.second),
      };
    }
    if (
      !this.stepCopy?.tasks.some((task) => task.kind === 'select' && task.reading === 'speed-min')
    )
      return;
    const tracer = this.tutorial.roles()['E'];
    const speed = tracer && this.comparison.minimumSpeed(tracer.id);
    // Undo clears the before curve. Never relabel the current speed as an old one.
    if (!speed || (speed.before === undefined && this.tutorial.viewingCompleted())) return;
    return {
      title: `Minimum speed of Joint ${tracer.name}`,
      unit: speed.unit,
      firstLabel: 'Before drag',
      first: speed.before ?? speed.current,
      secondLabel: 'Current',
      second: speed.before === undefined ? undefined : speed.current,
    };
  }

  protected get showPreview(): boolean {
    return this.stepCopy.tasks.some(
      (task) => !['mode', 'select', 'event', 'double-load'].includes(task.kind)
    );
  }

  protected get showHelp(): boolean {
    return (
      !this.tutorial.viewingCompleted() &&
      this.tutorial.viewedStep === this.tutorial.step() &&
      this.tutorial.hasNextTask()
    );
  }

  protected get doors(): Lesson[] {
    return this.catalog.recommendedAfter(this.lesson.id);
  }

  protected closeIfOutside(event: Event, anchor: HTMLElement): void {
    if (!anchor.contains(event.target as Node)) this.optionsOpen.set(false);
  }

  protected dismissOptions(event: Event, button: HTMLButtonElement): void {
    if (!this.optionsOpen()) return;
    // Leave any Setup page under the tutorial open on this Escape.
    event.stopPropagation();
    this.optionsOpen.set(false);
    button.focus();
  }

  protected advance(): void {
    // The setup exercise has been read. Give its space back to the drawing.
    if (
      this.stepCopy.tasks.some((task) => task.kind === 'event' && task.event === 'setup-open') &&
      [RightPanelComponent.KINEMATIC_SETUP_TAB, RightPanelComponent.FORCE_SETUP_TAB].includes(
        RightPanelComponent.openTab
      )
    ) {
      RightPanelComponent.dismiss();
    }
    this.tutorial.goForward();
  }

  protected openLibrary(): void {
    this.close(false);
    TemplatesComponent.openIn(this.dialog);
  }

  protected close(say = true): void {
    this.cancelAdvance();
    if (this.tutorial.onSummary()) {
      this.tutorial.finish();
      return;
    }
    this.tutorial.exit();
    if (say) {
      this.notify.success(
        'tutorial.closed',
        'Your drawing stays on the grid. Choose Tutorials from the Project menu to resume.'
      );
    }
  }

  protected doThisStepForMe(): void {
    this.cancelAdvance();
    if (this.tutorial.helpEvent() === 'setup-open') {
      RightPanelComponent.insistOn(
        this.lesson.id === 'force'
          ? RightPanelComponent.FORCE_SETUP_TAB
          : RightPanelComponent.KINEMATIC_SETUP_TAB
      );
      this.tutorial.record('setup-open');
    } else if (this.tutorial.assistNextTask() === 'blocked') {
      RightPanelComponent.insistOn(RightPanelComponent.KINEMATIC_SETUP_TAB);
    }
  }

  private readyToAdvance(): boolean {
    return (
      !this.tutorial.onSummary() &&
      !this.optionsOpen() &&
      !this.stepCopy.tasks.some(
        (task) =>
          task.kind === 'select' ||
          (task.kind === 'event' && ['setup-open', 'marker', 'play', 'drag'].includes(task.event))
      ) &&
      this.tutorial.autoAdvance() &&
      !this.tutorial.reviewingEarlierStep() &&
      this.tutorial.isRunning() &&
      this.tutorial.ownsDrawing() &&
      this.tutorial.canGoForward()
    );
  }

  private cancelAdvance(): void {
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = undefined;
  }

  private scheduleAdvance(): void {
    const page = this.tutorial.viewedStep;
    if (!this.readyToAdvance()) {
      this.cancelAdvance();
      return;
    }
    if (this.pending?.page === page) return;
    this.cancelAdvance();
    this.pending = {
      page,
      timer: setTimeout(() => {
        this.pending = undefined;
        if (this.readyToAdvance() && this.tutorial.viewedStep === page) this.tutorial.goForward();
      }, TutorialPanelComponent.SETTLE_MS),
    };
  }
}

function arrive(offset: number) {
  return [
    style({ opacity: 0, transform: `translateX(${offset}px)` }),
    animate('220ms cubic-bezier(0.2, 0, 0, 1)', style({ opacity: 1, transform: 'none' })),
  ];
}
