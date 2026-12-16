import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  SimpleChanges,
  input,
  output,
} from '@angular/core';
import { animate, AUTO_STYLE, state, style, transition, trigger } from '@angular/animations';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'collapsible-subsection',
  animations: [
    trigger('openClose', [
      state(
        'open',
        style({
          visibility: AUTO_STYLE,
          height: AUTO_STYLE,
          opacity: '1',
        })
      ),
      // `display` is not animatable — Angular warns and drops it, so the
      // collapse relies on the box shrinking to nothing instead. `.panel-content`
      // clips its overflow so the content is hidden once the height reaches 0.
      state(
        'closed',
        style({
          visibility: 'hidden',
          opacity: '0',
          height: '0px',
          // Top and bottom only. Taking the sides to zero as well made the
          // text box widen by thirty pixels as the section opened, and every
          // line re-wrapped on every frame of it.
          paddingTop: '0px',
          paddingBottom: '0px',
        })
      ),
      transition(':enter', []),
      transition('open => closed', [animate('70ms ease-in')]),
      transition('closed => open', [animate('130ms ease-out')]),
    ]),
  ],
  templateUrl: './collapsible-subsection.component.html',
  styleUrls: ['./collapsible-subsection.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon],
})
export class CollapsibleSubsectionComponent implements OnChanges {
  readonly hideHeader = input<boolean>(false); //If this is true the content cannot be expanded

  @Input() expanded: boolean = false;
  /**
   * Whether the open/close animation is at rest, which is when the box may
   * stop clipping. Timed rather than read from the animation's own events: a
   * synthetic listener needs the animation providers, and a spec that mounts
   * a panel without them then throws on the listener alone.
   */
  protected settled = true;
  private settling?: ReturnType<typeof setTimeout>;
  private lastExpanded?: boolean;

  private unsettle(): void {
    this.lastExpanded = this.expanded;
    this.settled = false;
    clearTimeout(this.settling);
    this.settling = setTimeout(() => (this.settled = true), this.expanded ? 140 : 80);
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The first value is drawn, not moved to: at rest from the start, so a
    // closed section is closed on its first frame.
    if (changes['expanded']?.firstChange) {
      this.lastExpanded = this.expanded;
      return;
    }
    if (changes['expanded'] && this.expanded === this.lastExpanded) return;
    this.unsettle();
  }
  readonly titleLabel = input<string>('');
  /** Optional concise summary shown right-aligned while the section is collapsed. */
  readonly summary = input<string>('');
  readonly showSummaryWhenOpen = input(false);

  readonly closed = output<boolean>();
  readonly opened = output<boolean>();

  protected toggleExpand() {
    this.expanded = !this.expanded;
    this.unsettle();

    if (this.expanded) {
      this.opened.emit(true);
    } else {
      this.closed.emit(true);
    }
  }
}
