import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { RealJoint } from '../../model/joint';
import { RealLink } from '../../model/link';
import { guidedVelocity, type TutorialEditorGuide } from '../../model/tutorial-editor-guide';
import { VECTOR_ICON, VECTOR_INK } from '../../model/vector-trace';
import {
  ContextMenuBuilderService,
  DrawingSwitch,
} from '../../services/context-menu-builder.service';
import { LinkTraceService } from '../../services/link-trace.service';
import { MechanismService } from '../../services/mechanism.service';
import { SettingsService } from '../../services/settings.service';
import { MenuRow } from '../BLOCKS/context-menu/menu-model';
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
  /** The part whose switches these are (single selection). */
  readonly part = input<RealJoint | RealLink | undefined>(undefined);
  /** Homogeneous group of parts (multi-selection); falls back to `[part()]`. */
  readonly parts = input<readonly (RealJoint | RealLink)[] | undefined>(undefined);
  /** Switches this place does not offer, such as Force on a link in Edit. */
  readonly omit = input<DrawingSwitch['key'][]>([]);
  /** Off where a band's overline already names the block. */
  readonly tutorialGuide = input<TutorialEditorGuide>();
  protected readonly guidedVelocity = guidedVelocity;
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

  private targetParts(): readonly (RealJoint | RealLink)[] {
    const group = this.parts();
    if (group && group.length > 0) return group;
    const single = this.part();
    return single ? [single] : [];
  }

  /** The rows, rebuilt when anything they quote could have changed. */
  get switches(): DrawingSwitch[] {
    const targets = this.targetParts();
    if (targets.length === 0) return [];
    const key = [
      targets
        .map(
          (p) =>
            `${p instanceof RealJoint ? 'j' : 'l'}:${p.id}:${p instanceof RealJoint ? p.showCurve : this.linkTraces.isOn(p)}`
        )
        .join(','),
      this.mechanism.solveRevision,
      this.mechanism.vectorTraceVersion,
      this.settings.forceAnalysisMode.value,
      // A large drawing's force answer lands after the edit, under the same
      // revision; a Force row built from the held one is built again then.
      this.mechanism.forceAnswerIsHeld(),
    ].join('|');
    if (this.cache?.key !== key) {
      if (targets.length === 1) {
        this.cache = { key, switches: this.menuRules.drawingSwitches(targets[0]) };
      } else {
        const perPart = targets.map((p) => this.menuRules.drawingSwitches(p));
        const base = perPart[0] ?? [];
        const aggregated: DrawingSwitch[] = base.map((template) => {
          const matching = perPart
            .map((list, idx) => ({
              part: targets[idx],
              sw: list.find((s) => s.key === template.key),
            }))
            .filter(
              (entry): entry is { part: RealJoint | RealLink; sw: DrawingSwitch } => !!entry.sw
            );
          const available = matching.filter((e) => !e.sw.row.refusal);
          const allRefused = available.length === 0;
          return {
            key: template.key,
            help: template.help,
            row: new MenuRow({
              ...template.row,
              refusal: allRefused ? matching[0]?.sw.row.refusal : undefined,
              action: () => this.flipGroup(template.key, available),
            }),
          };
        });
        this.cache = { key, switches: aggregated };
      }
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

  private partIsOn(part: RealJoint | RealLink, key: DrawingSwitch['key']): boolean {
    if (key === 'traces') {
      return part instanceof RealJoint ? part.showCurve === true : this.linkTraces.isOn(part);
    }
    return this.mechanism.isVectorTraceOn(part, key);
  }

  /** Whether the chip is lit: read from the drawing, so a flip made from the menu shows here. */
  isOn(one: DrawingSwitch): boolean {
    const targets = this.targetParts();
    if (targets.length === 0) return false;
    if (targets.length === 1) return this.partIsOn(targets[0], one.key);
    const available = targets.filter((p) => {
      const sw = this.menuRules.drawingSwitches(p).find((s) => s.key === one.key);
      return sw && !sw.row.refusal;
    });
    return available.length > 0 && available.every((p) => this.partIsOn(p, one.key));
  }

  private flipGroup(
    key: DrawingSwitch['key'],
    available: { part: RealJoint | RealLink; sw: DrawingSwitch }[]
  ): void {
    if (available.length === 0) return;
    const targetOn = !available.every((e) => this.partIsOn(e.part, key));
    for (const entry of available) {
      if (this.partIsOn(entry.part, key) !== targetOn) {
        entry.sw.row.action();
      }
    }
  }

  /** The menu row's own action; a gray chip does nothing, and says why on hover. */
  flip(one: DrawingSwitch): void {
    if (one.row.refusal) return;
    one.row.action();
    this.cache = undefined;
  }
}
