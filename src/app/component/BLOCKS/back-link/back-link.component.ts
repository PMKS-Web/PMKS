import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';

/**
 * The way out of a sub-view, named for where it goes: "← All Mechanisms"
 * above the machine's name, "← Synthesis" above Motion Synthesis, "← Mechanism
 * Library" above Suggest a Mechanism.
 *
 * Three of these disagreed: two were a gray arrow with no words beside the
 * title, whose destination lived only in an aria-label, and one was this blue
 * link. The link won because it says where it goes before it is pressed, and
 * it stands above the title rather than beside it, so the title keeps its own
 * line and the link reads as a way out rather than as part of the name.
 *
 * Not for a step back inside a wizard, such as the export dialog's footer
 * Back: that is a step, not a place, and is a button beside Next.
 *
 * **The host is the box**, as with `close-button`: a caller places it by its
 * own class, and the button inside keeps the `backLink` class suites address.
 */
@Component({
  selector: 'back-link',
  templateUrl: './back-link.component.html',
  styleUrls: ['./back-link.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon],
})
export class BackLinkComponent {
  /** The name of the place it returns to, as that place titles itself. */
  readonly label = input.required<string>();
  /** Grayed while the view cannot be left, such as a form that is sending. */
  readonly disabled = input(false);
  readonly pressed = output<void>();
}
