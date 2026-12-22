import { ActiveObjService } from './active-obj.service';
import { AnalysisPanelStateService } from './analysis-panel-state.service';
import { Injectable, inject } from '@angular/core';
import { Link, RealLink } from '../model/link';
import type { SettingsService } from './settings.service';
import { selectableLinks } from '../model/selection';
import type { MechanismService } from './mechanism.service';

/**
 * Which links have their center-of-mass path drawn.
 *
 * Saved in the URL with the vector switches as 'V' entries (`transcoding/view-traces.ts`),
 * so it comes back with a shared link and through undo.
 */
@Injectable({ providedIn: 'root' })
export class LinkTraceService {
  private readonly panelState = inject(AnalysisPanelStateService);
  private readonly active = inject(ActiveObjService);
  private readonly enabled = new Set<string>();
  private revision = -1;
  private cached: { id: string; d: string }[] = [];

  isOn(link: Link): boolean {
    return this.enabled.has(link.id);
  }

  toggle(link: Link): void {
    if (!this.enabled.delete(link.id)) this.enabled.add(link.id);
    this.revision = -1;
  }

  /** The links switched on, by id, for the URL. */
  ids(): string[] {
    return [...this.enabled];
  }

  /** Exactly these switched on, for a URL being read back. */
  restore(ids: string[]): void {
    this.enabled.clear();
    ids.forEach((id) => this.enabled.add(id));
    this.revision = -1;
  }

  clear(): void {
    this.enabled.clear();
    this.revision = -1;
  }

  parts(mechanism: MechanismService): RealLink[] {
    return selectableLinks(mechanism.getLinks());
  }

  /** Whether a panel is pointing at this link's center of mass right now. */
  isPreviewed(link: Link, settings: SettingsService): boolean {
    return settings.previewCoMLinkId === link.id || this.panelState.previewCoM() === link.id;
  }

  showsMark(link: Link, mechanism: MechanismService, settings: SettingsService): boolean {
    return (
      this.isPreviewed(link, settings) ||
      (settings.isShowCOM.value &&
        link instanceof RealLink &&
        link.mass > 0 &&
        mechanism.links.includes(link)) ||
      this.isOn(link) ||
      mechanism.isVectorTraceOn(link, 'velocity') ||
      mechanism.isVectorTraceOn(link, 'acceleration')
    );
  }

  /**
   * Whether a link's CoM mark is painted right after its own body, in the
   * links layer, rather than on top of everything in #comTagHolder (#403).
   *
   * Two overlapping bars used to carry two marks on top of both, and nothing
   * said which was whose. Painted with its body, a mark sits under any link
   * drawn over that body, seen through its fill, so the stacking says it.
   * The mark a reader is working with still floats: the selected link's, which
   * is a drag handle, the one being dragged, and the one a panel previews. So
   * does any mark whose body is painted somewhere else, over the links layer --
   * a cylinder's member or welded mount, a slider's rider or plate, a
   * compound's leaf, a Schematic outline -- since its own body would cover it.
   */
  paintsMarkWithBody(
    link: Link,
    mechanism: MechanismService,
    settings: SettingsService,
    grid: { dragging?: Link; paintedElsewhere: boolean; synthesis: boolean }
  ): boolean {
    if (grid.synthesis || settings.isSchematic || grid.paintedElsewhere) return false;
    if (!(link instanceof RealLink) || !mechanism.getLinks().includes(link)) return false;
    return this.showsMark(link, mechanism, settings) && !this.markFloats(link, settings, grid);
  }

  private markFloats(link: Link, settings: SettingsService, grid: { dragging?: Link }): boolean {
    const selected = this.active.objType === 'Link' && this.active.selectedLink === link;
    return selected || grid.dragging === link || this.isPreviewed(link, settings);
  }

  paths(mechanism: MechanismService): { id: string; d: string }[] {
    if (this.revision === mechanism.solveRevision) return this.cached;
    this.revision = mechanism.solveRevision;
    this.cached = [];
    for (const link of this.parts(mechanism)) {
      if (!this.isOn(link)) continue;
      const solved = mechanism.mechanismSolving(link);
      if (!solved?.isMechanismValid()) continue;
      let d = '';
      let connected = false;
      for (const frame of solved.links) {
        const at = selectableLinks(frame).find((one) => one.id === link.id)?.CoM;
        if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) {
          connected = false;
          continue;
        }
        d += `${connected ? 'L' : 'M'} ${at.x} ${at.y} `;
        connected = true;
      }
      if (d) this.cached.push({ id: link.id, d });
    }
    return this.cached;
  }
}
