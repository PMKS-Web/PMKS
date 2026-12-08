import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DoCheck,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import {
  LiveNotification,
  NotificationKind,
  NotificationService,
} from '../../services/notification.service';
import { MatIcon } from '@angular/material/icon';
import { ShortcutTipDirective } from '../BLOCKS/shortcut-tip/shortcut-tip.directive';
import { MatDialog } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SelectedTabService, TabID } from '../../selected-tab.service';
import { ViewportService } from '../../services/viewport.service';

/**
 * The glyph that says which of the four this is before the sentence is read.
 *
 * `block` rather than an exclamation for a refusal: the app is declining, not
 * reporting damage, and the reader has done nothing wrong by asking.
 */
const ICONS: Record<NotificationKind, string> = {
  success: 'check_circle',
  refusal: 'block',
  warning: 'warning',
  // Information, not a fault: the plain (i) every reader knows.
  news: 'info',
  failure: 'error',
};

/**
 * What the app is saying right now, stacked newest last.
 *
 * Every message used to be the same white bar for the same four seconds, one
 * at a time — so "Message sent. Thank you for your feedback!" and "A cylinder
 * cannot fold onto itself" were the same object until you had read them both,
 * and a refusal arriving took away a warning nobody had read yet.
 */
@Component({
  selector: 'app-notification-stack',
  animations: [
    // In from above, out by collapsing so the ones below close the gap rather
    // than jumping up into it.
    trigger('card', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-8px)' }),
        animate('160ms cubic-bezier(0.4, 0, 0.2, 1)', style({ opacity: 1, transform: 'none' })),
      ]),
      transition(':leave', [
        animate(
          '140ms cubic-bezier(0.4, 0, 0.2, 1)',
          style({ opacity: 0, transform: 'translateY(-6px)' })
        ),
      ]),
    ]),
  ],
  templateUrl: './notification.component.html',
  styleUrls: ['./notification.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon, ShortcutTipDirective],
})
export class NotificationComponent implements AfterViewInit, DoCheck {
  notifications = inject(NotificationService);
  private readonly tabs = inject(SelectedTabService);
  private readonly viewport = inject(ViewportService);

  /**
   * Synthesis has no transport, so there is nothing for the stack to stand on
   * at the transport's clearance: it hung in mid-canvas. There it takes the
   * transport's own place on the bottom line instead.
   */
  get withoutTransport(): boolean {
    return this.tabs.getCurrentTab() === TabID.SYNTHESIZE;
  }

  private readonly stack = viewChild.required<ElementRef<HTMLElement>>('stack');
  /** The newest message the stack was raised for. */
  private raisedFor?: number;
  protected get maxVisible(): number {
    return this.viewport.isPhone() || this.viewport.isShort() ? 1 : 2;
  }
  expanded = false;

  constructor() {
    // A message still up when a dialog opens would go under it: a failure the
    // reader has not dismissed yet is as much about the screen as a new one.
    inject(MatDialog)
      .afterOpened.pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (this.notifications.live.length > 0) this.raise();
      });
  }

  ngAfterViewInit(): void {
    this.raise();
  }

  /** Asked every pass, because a message arriving is a change to a plain array. */
  ngDoCheck(): void {
    if (this.notifications.live.length <= this.maxVisible && this.expanded) {
      this.expanded = false;
    }
    const newest = this.notifications.live.at(-1)?.key;
    if (newest === undefined || newest === this.raisedFor) return;
    this.raisedFor = newest;
    this.raise();
  }

  get visibleNotifications(): readonly LiveNotification[] {
    const live = this.notifications.live;
    if (this.expanded || live.length <= this.maxVisible) return live;
    const rank: Record<NotificationKind, number> = {
      failure: 4,
      warning: 3,
      refusal: 2,
      news: 1,
      success: 0,
    };
    const indexed = live.map((item, idx) => ({ item, idx }));
    indexed.sort((a, b) => rank[b.item.kind] - rank[a.item.kind] || b.idx - a.idx);
    const keep = new Set(indexed.slice(0, this.maxVisible).map((entry) => entry.idx));
    return live.filter((_, idx) => keep.has(idx));
  }

  get hiddenCount(): number {
    return Math.max(0, this.notifications.live.length - this.visibleNotifications.length);
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded;
  }

  /**
   * Put the stack on top of everything, dialogs included.
   *
   * Angular's CDK opens dialogs, menus and tooltips as popovers in the
   * browser's top layer, which no z-index reaches: the library's Suggest a
   * Mechanism form refused, failed and offered Try again entirely behind its
   * own dialog. The stack is a popover too, and the top layer is ordered by
   * who was shown last, so it is shown again whenever a message arrives or a
   * dialog opens, and only while it has a message to show (`cardDone`).
   * Skipped where there is no popover API (the unit tests' DOM), which leaves
   * it an ordinary fixed element.
   */
  private raise(): void {
    const stack = this.stack().nativeElement;
    if (typeof stack.showPopover !== 'function' || this.notifications.live.length === 0) return;
    if (stack.matches(':popover-open')) stack.hidePopover();
    stack.showPopover();
  }

  /**
   * The last message has finished leaving: the stack leaves the top layer
   * with it. An open popover is there whether or not it holds anything: an
   * empty one, opened at boot and never closed, is a layer over the whole page
   * for the whole session, and iOS 26 Safari reads the open top layer when it
   * decides what to paint behind its bars (#396, read on the hardware). Shut,
   * it is `display: none`.
   */
  protected cardDone(toState: string): void {
    if (toState !== 'void' || this.notifications.live.length > 0) return;
    const stack = this.stack().nativeElement;
    if (typeof stack.hidePopover === 'function' && stack.matches(':popover-open')) {
      stack.hidePopover();
    }
  }

  iconFor(one: LiveNotification): string {
    return ICONS[one.kind];
  }

  /**
   * How a screen reader is told.
   *
   * A failure interrupts; the rest wait for a pause. Both are announced, which
   * is the point of the region existing at all.
   */
  politenessFor(one: LiveNotification): string {
    return one.kind === 'failure' ? 'assertive' : 'polite';
  }
}
