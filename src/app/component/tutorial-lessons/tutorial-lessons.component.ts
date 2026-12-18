import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { LESSON_SECTIONS, type Lesson, type LessonSection } from '../../model/tutorials/lesson';
import { LESSONS } from '../../model/tutorials/lessons';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { ActionCardComponent } from '../BLOCKS/action-card/action-card.component';
import { CollapsibleSubsectionComponent } from '../BLOCKS/collapsible-subsection/collapsible-subsection.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';
import { TutorialPreviewComponent } from '../tutorial-preview/tutorial-preview.component';

@Component({
  selector: 'app-tutorial-lessons',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './tutorial-lessons.component.html',
  styleUrl: './tutorial-lessons.component.scss',
  imports: [
    CollapsibleSubsectionComponent,
    ActionCardComponent,
    CloseButtonComponent,
    TutorialPreviewComponent,
  ],
})
export class TutorialLessonsComponent {
  protected readonly lessons = inject(TutorialLessonsService);
  private readonly guided = inject(TutorialService);
  private readonly entry = inject(TutorialEntryService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private headingNeedsFocus = true;

  /** Every lesson under its section, in the order they are meant to be taken. Nothing is locked. */
  protected readonly sections = LESSON_SECTIONS.map((section) => ({
    ...section,
    lessons: LESSONS.filter((lesson) => lesson.section === section.id),
  })).filter(({ lessons }) => lessons.length > 0);

  // When a tutorial is already in progress on the grid, keep the topic lists
  // collapsed beneath the top resume card so "Continue" is the clear primary
  // action and starting a different tutorial is an explicit choice.
  protected openSection: LessonSection | undefined = this.guided.canResume()
    ? undefined
    : (
        this.sections.find((section) =>
          section.lessons.some((lesson) => !this.lessons.completed(lesson.id))
        ) ?? this.sections[0]
      ).id;

  protected bodyScrolled = false;

  protected get inProgress():
    { lesson: Lesson; stepLabel: string; progress: number; review: boolean } | undefined {
    if (!this.guided.canResume()) return undefined;
    const total = this.guided.stepCount();
    const liveStep = this.guided.step();
    const review = this.guided.done && liveStep > total;
    const step = Math.min(liveStep, total);
    return {
      lesson: this.guided.lesson,
      stepLabel: review ? 'Summary' : `Step ${step} of ${total}`,
      progress: review ? 1 : total ? Math.max(0, step - 1) / total : 0,
      review,
    };
  }

  protected isInProgress(lesson: Lesson): boolean {
    return this.inProgress?.lesson.id === lesson.id;
  }

  protected onBodyScroll(event: Event): void {
    this.bodyScrolled = (event.target as HTMLElement).scrollTop > 0;
  }

  protected remaining(lessons: readonly Lesson[]): string {
    const left = lessons.filter((lesson) => !this.lessons.completed(lesson.id)).length;
    return left ? `${left} left` : 'Completed';
  }

  protected close(): void {
    if (this.guided.isRunning()) {
      if (this.guided.onSummary()) this.guided.finish();
      else this.guided.exit();
    }
    this.lessons.hide();
  }

  protected openLesson(lesson: Lesson): void {
    this.entry.open(lesson.id);
  }

  constructor() {
    afterRenderEffect({ write: () => this.focusHeading() });
  }

  focusHeading(): void {
    if (!this.headingNeedsFocus || !this.lessons.visible()) return;
    const heading = this.heading()?.nativeElement;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    this.headingNeedsFocus = heading.ownerDocument.activeElement !== heading;
  }
}
