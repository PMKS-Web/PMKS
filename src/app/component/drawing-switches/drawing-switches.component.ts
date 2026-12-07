import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { RealJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { VECTOR_ICON, VECTOR_INK } from '../../model/vector-trace';
import {
  ContextMenuBuilderService,
  DrawingSwitch,
} from '../../services/context-menu-builder.service';
import { LinkTraceService } from '../../services/link-trace.service';
import { MechanismService } from '../../services/mechanism.service';
import { SettingsService } from '../../services/settings.service';
import { ViewButtonComponent } from '../BLOCKS/view-button/view-button.component';

/** The chips' short names: the heading already says "on the drawing". */
const CHIP_LABEL: Record<DrawingSwitch['key'], string> = {
  traces: 'Path',
  velocity: 'Velocity',
  force: 'Force',
  acceleration: 'Acceleration',
};

/**
 * Show on Drawing: a part's path and its velocity, acceleration and reaction
 * vectors, switched on where they are drawn.
 *
 * One block for the Edit panel and both analysis panels, so a switch is in the
 * same place and reads the same way wherever a part is open. Path and the
 * vectors used to be split between them -- Trace Path was an Edit toggle, and
 * the vectors were chips only an analysis panel had -- although the right-click
 * menu offered all four in every mode.
 *
 * The rows are the menu's own (`ContextMenuBuilderService.drawingSwitches`),
 * so a chip is grayed for the reason the menu row is, and flips the same thing.
 * Every switch is saved in the URL and undone like any edit.
 */
@Component({
  selector: 'app-drawing-switches',
  templateUrl: './drawing-switches.component.html',
  styleUrls: ['./drawing-switches.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatIcon, MatTooltip, ViewButtonComponent],
})
export class DrawingSwitchesComponent {
  /** The part whose switches these are. */
  readonly part = input.required<RealJoint | RealLink>();
  /** Switches this place does not offer, such as Force on a link in Edit. */
  readonly omit = input<DrawingSwitch['key'][]>([]);
  /** Off where a band's overline already names the block. */
  readonly showHeading = input(true);
  /** The heading's help, when the place it sits in has a more exact one. */
  readonly help = input(
    'Draws this part’s path, and its velocity, acceleration or reaction force vectors, on the mechanism.'
  );

  private readonly mechanism = inject(MechanismService);
  private readonly settings = inject(SettingsService);
  private readonly menuRules = inject(ContextMenuBuilderService);
  private readonly linkTraces = inject(LinkTraceService);

  private cache?: { key: string; switches: DrawingSwitch[] };

  /** The rows, rebuilt when anything they quote could have changed. */
  get switches(): DrawingSwitch[] {
    const part = this.part();
    const key = [
      part.id,
      part instanceof RealJoint ? 'joint' : 'link',
      this.mechanism.solveRevision,
      this.mechanism.vectorTraceVersion,
      this.settings.forceAnalysisMode.value,
      part instanceof RealJoint ? part.showCurve : false,
    ].join('|');
    if (this.cache?.key !== key) {
      this.cache = { key, switches: this.menuRules.drawingSwitches(part) };
    }
    return this.cache.switches;
  }

  get shown(): DrawingSwitch[] {
    const omit = this.omit();
    return this.switches.filter((one) => !omit.includes(one.key));
  }

  /**
   * On hover: the menu's own reason when the chip is gray, else what it draws.
   *
   * Without the chip's name in front: the reader is pointing at it. The menu
   * row's `short` is left out too when there is a `long`, which already says it
   * in a sentence -- the two together made a gray chip's tooltip three.
   */
  tip(one: DrawingSwitch): string {
    const refusal = one.row.refusal;
    if (!refusal) return one.help;
    return refusal.long ?? `${refusal.short.charAt(0).toUpperCase()}${refusal.short.slice(1)}.`;
  }

  label(one: DrawingSwitch): string {
    return CHIP_LABEL[one.key];
  }

  /** The chip's glyph: the row's own icon, and the hidden path when a trace is off. */
  glyph(one: DrawingSwitch): string {
    if (one.key === 'traces') return this.isOn(one) ? 'show_path' : 'hide_path';
    return VECTOR_ICON[one.key];
  }

  /**
   * The glyph's ink: the arrow's own color when on, gray otherwise -- so a
   * reader learns the color here and meets it on the drawing.
   */
  ink(one: DrawingSwitch): string {
    if (one.row.refusal) return '#c4c7d0';
    if (!this.isOn(one)) return '#5f6368';
    return one.key === 'traces' ? '#3f51b5' : VECTOR_INK[one.key];
  }

  /** Whether the chip is lit: read from the drawing, so a flip made from the menu shows here. */
  isOn(one: DrawingSwitch): boolean {
    const part = this.part();
    if (one.key === 'traces') {
      return part instanceof RealJoint ? part.showCurve === true : this.linkTraces.isOn(part);
    }
    return this.mechanism.isVectorTraceOn(part, one.key);
  }

  /** The menu row's own action; a gray chip does nothing, and says why on hover. */
  flip(one: DrawingSwitch): void {
    if (one.row.refusal) return;
    one.row.action();
    this.cache = undefined;
  }
}
