import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { BUILD_ORDER, TutorialBuild } from '../../model/tutorial-lessons/builds';
import { TutorialConstructionService } from '../../services/tutorial-construction.service';
import { TUTORIAL_MODES } from '../../model/tutorial-lessons/catalog';
import { LessonCue, TutorialLesson, TutorialMode } from '../../model/tutorial-lessons/lesson';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { ChipComponent } from '../BLOCKS/chip/chip.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';
import { TutorialDemonstrationService } from '../../services/tutorial-demonstration.service';
import { ViewportService } from '../../services/viewport.service';

@Component({
  selector: 'app-tutorial-lessons',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './tutorial-lessons.component.html',
  styleUrl: './tutorial-lessons.component.scss',
  imports: [ButtonComponent, ChipComponent, CloseButtonComponent, MatIcon],
})
export class TutorialLessonsComponent {
  protected readonly lessons = inject(TutorialLessonsService);
  private readonly guided = inject(TutorialService);
  protected readonly entry = inject(TutorialEntryService);
  protected readonly phone = inject(ViewportService).isPhone;
  private readonly demonstrations = inject(TutorialDemonstrationService);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private headingNeedsFocus = true;

  protected readonly builds = BUILD_ORDER;
  protected readonly construction = inject(TutorialConstructionService);
  protected buildStep(build: TutorialBuild): number {
    return build.steps.findIndex((step) => !this.construction.satisfied(step));
  }
  protected openBuild(build: TutorialBuild): void {
    if (build.id === 'four-bar') this.openGuided();
    else this.entry.openBuild(build, this.modes[0]);
  }

  protected readonly modes = TUTORIAL_MODES;

  constructor() {
    afterRenderEffect({
      write: () => {
        this.lessons.current();
        if (!this.lessons.visible()) return;
        this.body()?.nativeElement.scrollTo(0, 0);
        this.headingNeedsFocus = true;
        this.focusHeading();
      },
    });
  }

  focusHeading(): void {
    if (!this.headingNeedsFocus || !this.lessons.visible()) return;
    const heading = this.heading()?.nativeElement;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    this.headingNeedsFocus = heading.ownerDocument.activeElement !== heading;
  }

  protected get guidedLabel(): string {
    return this.guided.canResume() ? 'Resume guided four-bar' : 'Build a four-bar';
  }

  protected openGuided(): void {
    this.entry.open();
  }

  protected startLesson(mode: TutorialMode, lesson: TutorialLesson): void {
    if (lesson.steps) this.entry.openLesson(mode, lesson);
    else this.openGuided();
  }

  protected showOnCanvas(cue: LessonCue, mode: TutorialMode): void {
    this.demonstrations.show(cue, mode.id);
  }

  protected close(): void {
    if (this.entry.workspace.active()) this.entry.exit();
    else this.lessons.hide();
  }
}
