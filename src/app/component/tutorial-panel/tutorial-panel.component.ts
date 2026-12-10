import { BUILD_ORDER } from '../../model/tutorial-lessons/builds';
import { ToggleComponent } from '../BLOCKS/toggle/toggle.component';
import { ActiveObjService } from '../../services/active-obj.service';
import { SaveHistoryService } from '../../services/save-history.service';
import { SelectedTabService, TabID } from '../../selected-tab.service';
import { RealJoint } from '../../model/joint';
import { BackLinkComponent } from '../BLOCKS/back-link/back-link.component';
import { ActionCardComponent } from '../BLOCKS/action-card/action-card.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  DoCheck,
  inject,
  signal,
} from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import { FormControl, FormGroup } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { MatCheckbox } from '@angular/material/checkbox';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { PanelNoticeComponent } from '../BLOCKS/panel-notice/panel-notice.component';
import { TutorialService } from '../../services/tutorial.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { NotificationService } from '../../services/notification.service';
import { RightPanelComponent } from '../right-panel/right-panel.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';

/**
 * The tutorial, as a drawer page.
 *
 * In the drawer rather than the left column because the left column is already
 * that mode's own panel — it says what the selected part is, and the analysis
 * page fills it with graph cards the last step is pointing at. The drawer is
 * where the app already keeps things that run alongside the drawing instead of
 * describing a selection.
 */
@Component({
  selector: 'app-tutorial-panel',
  templateUrl: './tutorial-panel.component.html',
  styleUrls: ['./tutorial-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  animations: [
    // One step leaving as the next arrives, in the direction of travel. The
    // card used to cut from one step to the next in a single frame, at the
    // moment the student finished the move it was describing -- so the thing
    // they were reading was replaced by a thing they had not asked for, and
    // the only cue that anything had happened was that the words were now
    // different.
    trigger('stepSwap', [
      transition(':increment', arrive(26)),
      transition(':decrement', arrive(-26)),
    ]),
  ],
  imports: [
    MatIcon,
    MatCheckbox,
    NgTemplateOutlet,
    ButtonComponent,
    ToggleComponent,
    MatTooltip,
    PanelNoticeComponent,
    CloseButtonComponent,
    BackLinkComponent,
    ActionCardComponent,
  ],
})
export class TutorialPanelComponent implements DoCheck {
  private static readonly SETTLE_MS = 2100;
  private static readonly PREVIEW_MS = 700;
  private static readonly TASK_PAUSE_MS = 1000;
  private readonly destroy = inject(DestroyRef);
  private readonly active = inject(ActiveObjService);
  private readonly tabs = inject(SelectedTabService);
  private readonly history = inject(SaveHistoryService);
  private pending?: { page: number; timer: ReturnType<typeof setTimeout> };
  protected readonly assisting = signal(false);
  tutorial = inject(TutorialService);
  private notify = inject(NotificationService);
  protected readonly entry = inject(TutorialEntryService);
  protected readonly preferences = new FormGroup({
    autoScroll: new FormControl(this.tutorial.autoScroll(), { nonNullable: true }),
  });

  constructor() {
    this.destroy.onDestroy(() => this.cancelAdvance());
    this.preferences.controls.autoScroll.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((enabled) => this.tutorial.setAutoScroll(enabled));
  }

  protected get otherBuilds() {
    const current = this.tutorial.build?.id ?? 'four-bar';
    return BUILD_ORDER.filter(({ id }) => id !== current);
  }

  /**
   * Ask the drawing whether the step has changed, once per cycle.
   *
   * A subscription would be tidier, and there is nothing to subscribe to: an
   * edit ends in `updateMechanism`, which publishes on nothing this could
   * listen to. Change detection runs after every gesture that could move the
   * tutorial on, which makes it the honest place to ask.
   */
  ngDoCheck(): void {
    this.tutorial.noticeStep();
    this.scheduleAdvance();
  }

  get bars(): {
    number: number;
    done: boolean;
    here: boolean;
    reachable: boolean;
    summary: boolean;
  }[] {
    const viewed = this.tutorial.viewedStep;
    const reached = this.tutorial.drawingStep();
    const count = this.tutorial.stepCount();
    return Array.from({ length: count + 1 }, (_, index) => {
      const number = index + 1;
      const here = number === viewed;
      return {
        number,
        done:
          number > count
            ? this.tutorial.done
            : number < reached ||
              (here && this.tutorial.viewingCompleted()) ||
              (number === count && this.tutorial.done),
        here,
        reachable: this.tutorial.canVisitStep(number),
        summary: number > count,
      };
    });
  }

  get needsCorrection(): boolean {
    return (
      this.tutorial.viewedStep === this.tutorial.drawingStep() &&
      !this.tutorial.viewingCompleted() &&
      this.tutorial.requiresCorrection()
    );
  }

  get lead(): string {
    return `Step ${this.tutorial.viewedStep} of ${this.tutorial.stepCount()}. Build ${this.tutorial.mechanismName} and see how it moves.`;
  }

  close(): void {
    this.tutorial.exit();
    this.notify.success(
      'tutorial.closed',
      'Your drawing stays on the grid. Choose Tutorials from the Project menu to resume.'
    );
  }

  private readyToAdvance(): boolean {
    return (
      !this.assisting() &&
      this.tutorial.autoScroll() &&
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
    } else if (this.pending?.page !== page) {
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

  private pausePreview(ms = TutorialPanelComponent.PREVIEW_MS): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private showAssistTargets(): readonly RealJoint[] {
    if (this.tutorial.kinematicStep() && !this.tutorial.onlyPlaybackRemaining()) {
      this.tabs.setTab(TabID.ANALYZE);
      return [];
    }
    const guide = this.tutorial.editorGuide();
    if (!guide || guide.action === 'review' || guide.action === 'observe') return [];
    const targets = guide.joints?.filter(
      (part): part is RealJoint =>
        part instanceof RealJoint && (guide.action !== 'ground' || !part.ground)
    );
    if (guide.action !== 'ground' && targets && targets.length > 1) return [];
    if (guide.link) this.active.updateSelectedObj(guide.link);
    else if (targets?.length) {
      const [first, ...others] = targets;
      this.active.replacePartSelection(first);
      others.forEach((joint) => this.active.togglePartSelection(joint));
    }
    return guide.action === 'ground' ? (targets ?? []) : [];
  }

  async doStepForMe(): Promise<void> {
    if (this.assisting()) return;
    const page = this.tutorial.viewedStep;
    const build = this.tutorial.build;
    const entry = this.history.currentEntry();
    const stillHere = () =>
      !this.destroy.destroyed &&
      this.tutorial.isRunning() &&
      this.tutorial.ownsDrawing() &&
      this.tutorial.build === build &&
      this.tutorial.viewedStep === page;
    this.assisting.set(true);
    const group = this.showAssistTargets();
    try {
      await this.pausePreview();
      if (!stillHere() || this.history.currentEntry() !== entry) return;
      if (!this.tutorial.doStepForMe()) {
        RightPanelComponent.insistOn(RightPanelComponent.KINEMATIC_SETUP_TAB);
        return;
      }
      const after = this.history.currentEntry();
      if (!build && page === 2 && after !== entry && !this.tutorial.viewingCompleted()) {
        await this.pausePreview(TutorialPanelComponent.TASK_PAUSE_MS);
        if (stillHere() && this.history.currentEntry() === after) this.tutorial.doStepForMe();
        return;
      }
      if (after !== entry && this.tutorial.pendingInputSpeed()) {
        await this.pausePreview(TutorialPanelComponent.TASK_PAUSE_MS);
        if (!stillHere() || this.history.currentEntry() !== after) return;
        this.tutorial.assistInputSpeed();
      }
      if (page !== this.tutorial.stepCount()) return;
      const beforePlay = this.history.currentEntry();
      await this.pausePreview();
      if (stillHere() && this.history.currentEntry() === beforePlay)
        this.tutorial.playAssistedStep();
    } finally {
      if (
        stillHere() &&
        group.length > 1 &&
        this.active.selectedParts.length === group.length &&
        group.every((joint) => this.active.containsPart(joint))
      ) {
        this.active.clearPartSelection();
      }
      this.assisting.set(false);
    }
  }
}

/**
 * The step that has just arrived comes in from the side it came from: forwards
 * from the right, backwards from the left.
 *
 * The element itself is animated rather than the two steps being crossfaded
 * past each other. A crossfade needs both on screen at once, which means either
 * the card jumping to the height of two steps stacked or the outgoing one being
 * torn out of the layout — and neither is worth it for a movement this short.
 */
function arrive(offset: number) {
  return [
    style({ opacity: 0, transform: `translateX(${offset}px)` }),
    animate('220ms cubic-bezier(0.2, 0, 0, 1)', style({ opacity: 1, transform: 'none' })),
  ];
}
