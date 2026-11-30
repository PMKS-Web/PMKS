import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  viewChild,
} from '@angular/core';
import { BUILD_ORDER, TutorialBuild } from '../../model/tutorial-lessons/builds';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { ChipComponent } from '../BLOCKS/chip/chip.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';

@Component({
  selector: 'app-tutorial-lessons',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './tutorial-lessons.component.html',
  styleUrl: './tutorial-lessons.component.scss',
  imports: [ChipComponent, CloseButtonComponent],
})
export class TutorialLessonsComponent {
  protected readonly lessons = inject(TutorialLessonsService);
  private readonly guided = inject(TutorialService);
  protected readonly entry = inject(TutorialEntryService);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private headingNeedsFocus = true;

  protected readonly builds = BUILD_ORDER;
  protected openBuild(build: TutorialBuild): void {
    this.entry.chooseBuild(build);
  }

  protected label(build: TutorialBuild): string {
    if (!this.guided.canResume() || (this.guided.build?.id ?? 'four-bar') !== build.id)
      return build.title;
    return build.id === 'four-bar'
      ? 'Resume guided four-bar'
      : build.title.replace(/^Build /, 'Resume ');
  }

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

  protected close(): void {
    if (this.entry.workspace.active()) this.entry.exit();
    else this.lessons.hide();
  }
}
