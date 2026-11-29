import { Component, ElementRef, afterRenderEffect, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { TUTORIAL_MODES } from '../../model/tutorial-lessons/catalog';
import { TutorialLesson, TutorialMode } from '../../model/tutorial-lessons/lesson';
import { SelectedTabService } from '../../selected-tab.service';
import { TutorialEntryService } from '../../services/tutorial-entry.service';
import { TutorialLessonsService } from '../../services/tutorial-lessons.service';
import { TutorialService } from '../../services/tutorial.service';
import { ButtonComponent } from '../BLOCKS/button/button.component';
import { ChipComponent } from '../BLOCKS/chip/chip.component';
import { CloseButtonComponent } from '../BLOCKS/close-button/close-button.component';
import { TemplatesComponent } from '../MODALS/templates/templates.component';

@Component({
  selector: 'app-tutorial-lessons',
  templateUrl: './tutorial-lessons.component.html',
  styleUrl: './tutorial-lessons.component.scss',
  imports: [ButtonComponent, ChipComponent, CloseButtonComponent, MatIcon],
})
export class TutorialLessonsComponent {
  protected readonly lessons = inject(TutorialLessonsService);
  private readonly guided = inject(TutorialService);
  private readonly entry = inject(TutorialEntryService);
  private readonly tabs = inject(SelectedTabService);
  private readonly dialog = inject(MatDialog);
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private headingNeedsFocus = true;

  protected readonly modes = TUTORIAL_MODES;
  protected readonly activeMode = toSignal(this.tabs.tabChanged, { requireSync: true });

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
    if (lesson.steps) this.lessons.start(mode, lesson);
    else this.openGuided();
  }

  protected openExample(name: string): void {
    TemplatesComponent.openIn(this.dialog, name);
  }
}
