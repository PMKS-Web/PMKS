import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { BUILD_ORDER, TutorialCatalogCard } from '../../model/tutorial-lessons/builds';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { ActionCardComponent } from '../BLOCKS/action-card/action-card.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';

@Component({
  selector: 'app-tutorial-lessons',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './tutorial-lessons.component.html',
  styleUrl: './tutorial-lessons.component.scss',
  imports: [ActionCardComponent, CloseButtonComponent],
})
export class TutorialLessonsComponent {
  protected readonly lessons = inject(TutorialLessonsService);
  private readonly guided = inject(TutorialService);
  private readonly entry = inject(TutorialEntryService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private headingNeedsFocus = true;

  protected readonly builds = BUILD_ORDER;

  protected openBuild(build: TutorialCatalogCard): void {
    this.entry.open(build.id);
  }

  protected label(build: TutorialCatalogCard): string {
    return this.guided.canResume() && (this.guided.build?.id ?? 'four-bar') === build.id
      ? build.title.replace(/^Build (?:a|an) /, 'Resume Guided ')
      : build.title;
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
