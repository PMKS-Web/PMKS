import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { KeyboardShortcutsService } from '../../../services/keyboard-shortcuts.service';
import {
  CdkMenu,
  CdkMenuGroup,
  CdkMenuItem,
  CdkMenuItemRadio,
  MENU_STACK,
} from '@angular/cdk/menu';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip, TooltipPosition } from '@angular/material/tooltip';
import { TOOLTIPS_ARE_LABELS } from '../tooltips-are-labels';
import { ShortcutTipDirective } from '../shortcut-tip/shortcut-tip.directive';
import {
  ContextMenuModel,
  MenuChoice,
  MenuChoiceOption,
  MenuCrossing,
  MenuHeaderLock,
  MenuRow,
  lastContextMenuPointer,
  lastContextMenuWasKeyboard,
  menuIsEmpty,
} from './menu-model';

/**
 * How many values of the choice share a row.
 *
 * The stylesheet is where it happens -- `.cm-choice__cell` takes half the grid
 * minus a gap -- and this is the same number said where the component can read
 * it, so that "which column is this value in" is arithmetic rather than a guess
 * at four.
 */
const CHOICE_COLUMNS = 2;

/**
 * The right-click menu.
 *
 * A dumb renderer: every decision about what a row says, whether it can be
 * used and why not is made by `ContextMenuBuilderService`, which reads those
 * answers out of the model that enforces them. This lays them out.
 */
@Component({
  selector: 'app-context-menu',
  templateUrl: './context-menu.component.html',
  styleUrls: ['./context-menu.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    CdkMenu,
    CdkMenuGroup,
    CdkMenuItem,
    CdkMenuItemRadio,
    MatIcon,
    MatTooltip,
    ShortcutTipDirective,
  ],
  providers: [TOOLTIPS_ARE_LABELS],
})
export class ContextMenuComponent {
  readonly model = input<ContextMenuModel>({ groups: [] });
  /**
   * The stack the CDK opened this card on.
   *
   * A row is a `cdkMenuItem` and closes the card by itself; the crossing icon
   * is a plain button in the header, so it has to say so. A menu left standing
   * over a mode it no longer belongs to is the mode change half-done.
   */
  private readonly stack = inject(MENU_STACK, { optional: true });

  constructor() {
    // A shortcut acts on the selection, not on the card, and the card is a
    // snapshot: pressing K with a joint's menu open locked the joint and left
    // the menu showing the unlocked state, with a Delete row that was grayed
    // for a lock that had just been set, or live for one that had. Delete did
    // it behind the card. So any shortcut closes the card, and the next
    // right-click builds it again from what is now true.
    inject(KeyboardShortcutsService)
      .pressed.pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.stack?.closeAll());

    // A card opened with the pointer arms nothing.
    //
    // The CDK focuses the first item as it opens the card, and `CdkMenuItem`
    // triggers whatever has focus on Space or Enter however it got there. The
    // first item is the Revolute cell, so right-clicking a Prismatic joint and
    // then reaching for the transport -- Space is play/pause -- retyped the
    // joint and closed the card, with nothing having shown what was armed. The
    // project menu solves this by focusing the card rather than a row
    // (`TopBarComponent.openMenu`), which a CDK menu cannot do.
    //
    // So the first Space or Enter after a pointer open is spent turning the
    // ring on instead: what the next press will do is then something the
    // reader can see. Capture phase and on the host, because the cell's own
    // handler is a descendant's and bubbling reaches it first.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const arm = (event: KeyboardEvent) => {
      if (this.byKeyboard) return;
      if (event.key !== ' ' && event.key !== 'Spacebar' && event.key !== 'Enter') return;
      this.byKeyboard = true;
      event.preventDefault();
      event.stopPropagation();
    };
    host.addEventListener('keydown', arm, true);
    inject(DestroyRef).onDestroy(() => host.removeEventListener('keydown', arm, true));
  }
  private contextMenu!: HTMLElement;

  /**
   * Whether to draw the focus the CDK moves into this card as it opens it.
   *
   * The focus itself is not optional -- it is what lets the arrow keys reach
   * the Joint Type values at all. Drawing it is a separate question, and
   * `:focus-visible` is the wrong instrument for it: the browser reads a script
   * moving focus as keyboard work unless the reader's last act was a pointer
   * that moved focus itself, so a card opened by right-click came up with a
   * ring around its first value -- on the value that is already chosen, where a
   * ring reads as a second kind of "selected" -- and lost it again on the next
   * card, which reads as a bug in whichever value happened to be first.
   *
   * So the component answers, from the event that opened the card, and turns it
   * on the moment a reader who right-clicked reaches for the keys. Exactly what
   * `TopBarComponent.menuByKeyboard` does for the project menu; `menu-focus.mjs`
   * guards both.
   *
   * Answered in the field rather than in `ngAfterViewInit`, because it is bound
   * in this component's own template: writing it after the view has been
   * checked mutates an already-checked binding, which is NG0100 in dev mode for
   * every card that is opened from the keyboard.
   */
  protected byKeyboard = lastContextMenuWasKeyboard();

  /** A key pressed in here is a reader who wants to see where they are. */
  protected onKey(event: KeyboardEvent): void {
    // Escape only closes the card, so it is not a reason to paint a ring on the
    // way out.
    if (event.key !== 'Escape') this.byKeyboard = true;
  }

  ngAfterViewInit() {
    this.contextMenu = document.querySelector('#contextMenu') as HTMLElement;
    // Measured in the same tick the card is revealed, not in ngAfterViewInit:
    // the overlay has not been moved to the pointer yet at that point, so the
    // rect read there is the card sitting at the origin.
    setTimeout(() => {
      this.growFromThePointer();
      this.contextMenu.classList.add('show');
    }, 1);
  }

  /**
   * Start the scale-and-fade at the corner the pointer is in.
   *
   * The CDK flips the card at an edge, and a card that flips up and left while
   * growing down and right from its top-left reads as sliding into place from
   * somewhere else. Measured rather than predicted: whichever side of the
   * pointer the card actually landed on is the side it grows from.
   */
  private growFromThePointer(): void {
    const at = lastContextMenuPointer();
    const box = this.contextMenu.getBoundingClientRect();
    const fullWidth = this.contextMenu.offsetWidth || box.width;
    const fullHeight = this.contextMenu.offsetHeight || box.height;
    let top = box.top;
    let left = box.left;
    const pane = this.contextMenu.closest('.cdk-overlay-pane') as HTMLElement | null;
    if (pane && fullHeight > 0) {
      const margin = 12;
      let shiftX = 0;
      // Nudge clear of the clicked joint/link when the card opened flush on
      // the pointer and viewport room permits, so the subject stays in sight.
      const clearX = 16;
      if (Math.abs(left - at.x) <= 4 && left + fullWidth + clearX <= window.innerWidth - margin) {
        shiftX = clearX;
        left += shiftX;
      } else if (Math.abs(left + fullWidth - at.x) <= 4 && left - clearX >= margin) {
        shiftX = -clearX;
        left += shiftX;
      }
      let maxBottom = window.innerHeight - margin;
      if (window.innerHeight >= 650) {
        document.querySelectorAll<HTMLElement>('[data-canvas-inset="bottom"]').forEach((el) => {
          const dock = el.getBoundingClientRect();
          if (dock.width === 0 || dock.height === 0) return;
          const overlapsX = left + fullWidth > dock.left - 8 && left < dock.right + 8;
          if (overlapsX && dock.top > margin) {
            maxBottom = Math.min(maxBottom, dock.top - margin);
          }
        });
      }
      let shiftY = 0;
      const fullBottom = top + fullHeight;
      if (fullBottom > maxBottom) {
        shiftY = -Math.min(fullBottom - maxBottom, Math.max(0, top - margin));
        top += shiftY;
      }
      if (shiftX !== 0 || shiftY !== 0) {
        pane.style.transform = `translate(${Math.round(shiftX)}px, ${Math.round(shiftY)}px)`;
      }
    }
    const across = left + fullWidth / 2 > at.x ? 'left' : 'right';
    const down = top + fullHeight / 2 > at.y ? 'top' : 'bottom';
    this.contextMenu.style.transformOrigin = `${down} ${across}`;
  }

  /**
   * Nothing to say, so nothing to show.
   *
   * The CDK opens the card on every right-click; a target with no rows and no
   * name would otherwise leave a blank white sliver on the canvas.
   */
  empty(): boolean {
    const model = this.model();
    return !model.header && menuIsEmpty(model);
  }

  /** Grayed is grayed: a row that says why it cannot be used does not act. */
  run(row: MenuRow): void {
    if (row.disabled) return;
    row.action();
  }

  /** The same rule for a value of the choice at the top of the card. */
  choose(option: MenuChoiceOption): void {
    if (option.refusal) return;
    option.action();
  }

  /**
   * What a value says on hover: why it cannot be chosen, or, on the chosen one,
   * what is wrong with it as it stands. Nothing is printed under the grid.
   */
  hoverTextFor(choice: MenuChoice, option: MenuChoiceOption, index: number): string {
    if (option.refusal) return option.refusal.long ?? option.refusal.short;
    if (index !== choice.chosen) return '';
    return choice.fault?.long ?? (this.settled(choice) ? this.sharedReason(choice) : '');
  }

  /**
   * Whether every other value is refused, so the chosen one is a reading rather
   * than a control. Left live, it took the hover and the focus ring while the
   * three beside it were grayed, and looked like the one thing left to press.
   */
  protected settled(choice: MenuChoice): boolean {
    const others = choice.options.filter((_, index) => index !== choice.chosen);
    return others.length > 0 && others.every((option) => !!option.refusal);
  }

  /** The reason the others are refused, when they are all refused for one. */
  private sharedReason(choice: MenuChoice): string {
    const reasons = new Set(
      choice.options
        .filter((option) => option.refusal)
        .map((option) => option.refusal!.long ?? option.refusal!.short)
    );
    return reasons.size === 1 ? [...reasons][0] : '';
  }

  /**
   * Which side of the card a value's reason opens on: outward, away from the
   * card, so that it lies over neither the value beside it nor the ladder
   * below.
   *
   * The whole grid used to open to the right, which for the left column is the
   * right column: pointing at a grayed Pin-in-slot covered Prismatic and
   * Welded, and the press meant for one of them landed on the reason. The
   * panel's own card is 212px and a tooltip is 200, so by column is the rule
   * that fits -- the reason clears the card on whichever side it went out.
   *
   * The Edit panel's control answers the same question by row (`sideFor` in
   * `segmented-block`), because its neighbours are above and below it and a
   * panel has no room to either side. Same rule, different geometry.
   */
  protected reasonSide(index: number): TooltipPosition {
    return index % CHOICE_COLUMNS === 0 ? 'left' : 'right';
  }

  protected lockLabel(lock: MenuHeaderLock): string {
    return lock.locked ? 'Unlock' : 'Lock';
  }

  toggleHeaderLock(lock: MenuHeaderLock): void {
    if (lock.refusal) return;
    lock.action();
    this.stack?.closeAll();
  }

  cross(crossing: MenuCrossing): void {
    if (crossing.refusal) return;
    crossing.action();
    this.stack?.closeAll();
  }
}
