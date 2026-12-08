import { BackLinkComponent } from '../BLOCKS/back-link/back-link.component';
import { ActionCardComponent } from '../BLOCKS/action-card/action-card.component';
import { ChangeDetectionStrategy, Component, DoCheck, inject } from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { PanelNoticeComponent } from '../BLOCKS/panel-notice/panel-notice.component';
import { TutorialService } from '../../services/tutorial.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { UrlGenerationService } from '../../services/url-generation.service';
import { NotificationService } from '../../services/notification.service';
import { ExportFlowService } from '../../services/export/export-flow.service';
import { TemplatesComponent } from '../MODALS/templates/templates.component';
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
    MatTooltip,
    PanelNoticeComponent,
    CloseButtonComponent,
    BackLinkComponent,
    ActionCardComponent,
  ],
})
export class TutorialPanelComponent implements DoCheck {
  tutorial = inject(TutorialService);
  private urlGeneration = inject(UrlGenerationService);
  private notify = inject(NotificationService);
  private exportFlow = inject(ExportFlowService);
  private dialog = inject(MatDialog);
  protected readonly entry = inject(TutorialEntryService);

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
              (number === count && this.tutorial.done && !this.tutorial.replaying),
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

  /**
   * The last step, on a mechanism that will not run, cannot be done for the
   * student. What can be done is to show them the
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
    this.notify.success('share.copied', 'Project link copied. It opens this drawing.');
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
