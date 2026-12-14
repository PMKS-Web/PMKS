import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { LESSON_SECTIONS, type Lesson } from '../../model/tutorials/lesson';
import { LESSONS } from '../../model/tutorials/lessons';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { ActionCardComponent } from '../BLOCKS/action-card/action-card.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';
import { TutorialPreviewComponent } from '../tutorial-preview/tutorial-preview.component';

@Component({
  selector: 'app-tutorial-lessons',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './tutorial-lessons.component.html',
  styleUrl: './tutorial-lessons.component.scss',
  imports: [ActionCardComponent, CloseButtonComponent, TutorialPreviewComponent],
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

  protected jump(id: string): void {
    const heading = this.heading()?.nativeElement.parentElement?.querySelector<HTMLElement>(
      '#tutorial-' + id
    );
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  }

  protected close(): void {
    if (this.guided.isRunning()) this.guided.exit();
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
