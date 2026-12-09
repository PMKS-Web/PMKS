import { ChangeDetectionStrategy, Component, DoCheck, inject, signal } from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { PanelNoticeComponent } from '../BLOCKS/panel-notice/panel-notice.component';
import { ChipComponent } from '../BLOCKS/chip/chip.component';
import { TutorialService } from '../../services/tutorial.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { MechanismService } from '../../services/mechanism.service';
import { UrlGenerationService } from '../../services/url-generation.service';
import { NotificationService } from '../../services/notification.service';
import { ExportFlowService } from '../../services/export/export-flow.service';
import { TemplatesComponent } from '../MODALS/templates/templates.component';
import { RightPanelComponent } from '../right-panel/right-panel.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';
import { ViewportService } from '../../services/viewport.service';
import { SelectedTabService } from '../../selected-tab.service';
import { DragStateService } from '../../services/drag-state.service';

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
  imports: [MatIcon, MatTooltip, ChipComponent, CloseButtonComponent, PanelNoticeComponent],
})
export class TutorialPanelComponent implements DoCheck {
  tutorial = inject(TutorialService);
  private mechanism = inject(MechanismService);
  private urlGeneration = inject(UrlGenerationService);
  private notify = inject(NotificationService);
  private exportFlow = inject(ExportFlowService);
  private dialog = inject(MatDialog);
  private entry = inject(TutorialEntryService);
  private tabs = inject(SelectedTabService);
  private dragState = inject(DragStateService, { optional: true });
  readonly viewport = inject(ViewportService);

  /** User-toggled compact step row on phones so instructions stay out of the way on demand. */
  readonly phoneFolded = signal(false);
  /** Remember when the reader deliberately folded the card, so minor state changes don't fight them. */
  private userFolded = false;
  private lastInAnalysis = this.tabs.isAnalysisMode();
  private lastViewedStep = this.tutorial.viewedStep;

  get isPhoneFolded(): boolean {
    return (
      this.viewport.isPhone() &&
      (this.phoneFolded() || this.tabs.sheetHeight() !== 'small' || !!this.dragState?.isPlacingTool)
    );
  }

  togglePhoneFold(): void {
    if (!this.viewport.isPhone()) return;
    if (this.tabs.sheetHeight() !== 'small') {
      this.tabs.sheetHeight.set('small');
      this.phoneFolded.set(false);
      this.userFolded = false;
      return;
    }
    const next = !this.phoneFolded();
    this.phoneFolded.set(next);
    this.userFolded = next;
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
    const inAnalysis = this.tabs.isAnalysisMode();
    if (inAnalysis !== this.lastInAnalysis) {
      this.lastInAnalysis = inAnalysis;
      // Entering an analysis mode on a phone puts a chart in the bottom sheet:
      // fold the tutorial to its one-line bar once so the chart and canvas aren't
      // squeezed behind a full instruction card. Tapping the bar still opens it.
      if (inAnalysis && this.viewport.isPhone()) {
        this.phoneFolded.set(true);
      }
    }
    if (this.tutorial.viewedStep !== this.lastViewedStep) {
      this.lastViewedStep = this.tutorial.viewedStep;
      if (!this.userFolded && !inAnalysis) {
        this.phoneFolded.set(false);
      }
    }
  }

  /**
   * One segment per step: filled behind the student, hollow ahead, and only
   * pressable as far as the drawing has actually got.
   */
  get bars(): { done: boolean; here: boolean; reachable: boolean }[] {
    const viewed = this.tutorial.viewedStep;
    const reached = this.tutorial.step();
    return Array.from({ length: this.tutorial.stepCount() }, (_, index) => ({
      done: index + 1 < reached,
      here: index + 1 === viewed,
      reachable: index + 1 <= reached,
    }));
  }

  get lead(): string {
    return `${this.stepCount}. Build a four-bar and read a velocity.`;
  }

  get stepCount(): string {
    return `Step ${this.tutorial.viewedStep} of ${this.tutorial.stepCount()}`;
  }

  /**
   * What the Kinematic Analysis chip says right now, quoted rather than
   * retyped.
   *
   * The mock spelled it "1 to set", which is the *Force* chip's wording — the
   * kinematic one counts fixes. Reading the real number is the only way the
   * sentence cannot drift from the control it is teaching.
   */
  get chipText(): string {
    const blockers = this.mechanism.blockerCount();
    return blockers === 0 ? 'Ready' : `${blockers} ${blockers === 1 ? 'fix' : 'fixes'}`;
  }

  /**
   * And in the color it is wearing, for the same reason.
   *
   * A quotation that reads the right number in the wrong color teaches the
   * wrong thing about what the color means.
   */
  get chipKind(): 'blocker' | 'ok' {
    return this.mechanism.blockerCount() === 0 ? 'ok' : 'blocker';
  }

  /** Step four is the one lesson about the app rather than about linkages. */
  get showsChipHint(): boolean {
    return this.tutorial.viewedStep === 4;
  }

  /**
   * Closing happens, and then says where the tutorial went.
   *
   * A dialog asking permission first was too heavy for a thing that costs
   * nothing: the drawing is untouched either way, and the only real question —
   * "how do I get it back?" — is answered better after the fact than as a
   * question the reader has to dismiss before they can act.
   */
  close(): void {
    const wasDone = this.tutorial.done;
    this.tutorial.exit();
    if (!wasDone) {
      this.notify.success(
        'tutorial.closed',
        'Tutorial closed. Reopen it anytime from the top-left project menu.'
      );
    }
  }

  /**
   * Starting again clears the grid, so it asks — but only where there is
   * something to lose. A confirmation over an empty drawing is a question with
   * one answer.
   */
  restart(): void {
    this.entry.restart();
  }

  /**
   * The last step, on a mechanism that will not run, cannot be done for the
   * student: there is nothing to read. What can be done is to show them the
   * list of what is missing, under the card that sent them there.
   */
  doStepForMe(): void {
    if (!this.tutorial.doStepForMe()) {
      RightPanelComponent.insistOn(RightPanelComponent.KINEMATIC_SETUP_TAB);
    }
  }

  // ---------- the three doors ----------

  openExport(): void {
    this.exportFlow.reset();
    RightPanelComponent.insistOn(RightPanelComponent.EXPORT_TAB);
  }

  shareProject(): void {
    this.urlGeneration.copyFullUrl();
    this.notify.success('share.copied', 'Link copied. It opens this exact mechanism.');
  }

  openTemplates(): void {
    // The library takes over the whole task from here. Leaving the completed
    // tutorial pinned behind its modal made the first template open into a
    // drawer that was still telling the reader what to do next.
    this.tutorial.exit();
    TemplatesComponent.openIn(this.dialog);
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
