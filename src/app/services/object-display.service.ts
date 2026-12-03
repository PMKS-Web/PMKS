import { Injectable, NgZone, inject } from '@angular/core';
import { pillWidthPx } from '../component/new-grid/canvas-pill/pill-width';
import {
  CanvasPill,
  clampPillToFreeCanvas,
  displayCanvasLinkName,
  isAxisNumberClear,
} from '../component/new-grid/canvas-affordances';
import { DRAWING_STYLES, storeDrawingStyle } from '../model/drawing-style';
import { linkArtwork, schematicLink } from '../model/link-artwork';
import { Link, RealLink } from '../model/link';
import { Halo, holds, selectionHalos } from '../model/selection-halo';
import { ActiveObjService } from './active-obj.service';
import { MechanismService } from './mechanism.service';
import { SettingsService } from './settings.service';
import { SvgGridService } from './svg-grid.service';
import { freeCanvasRect } from './view-framing';

/** The whole drawing shares one style. It has no route to document history or the solver. */
@Injectable({ providedIn: 'root' })
export class ObjectDisplayService {
  private mechanism = inject(MechanismService);
  private active = inject(ActiveObjService);
  private svgGrid = inject(SvgGridService, { optional: true });
  private zone = inject(NgZone, { optional: true });
  readonly settings = inject(SettingsService);

  selectedStyle(): string {
    return String(DRAWING_STYLES.indexOf(this.settings.drawingStyle.value));
  }

  chooseStyle(index: string | null): void {
    const style = DRAWING_STYLES[Number(index)];
    if (!style) return;
    this.settings.drawingStyle.next(style);
    storeDrawingStyle(style);
  }

  path(link: Link): string {
    return linkArtwork(link, this.settings.drawingScale, this.mechanism.sealedStructures());
  }

  skeleton(link: Link): string {
    return schematicLink(link, this.mechanism.sealedStructures());
  }

  /** Schematic's selection bands, under the lines they mark. */
  halos(): Halo[] {
    if (!this.settings.isSchematic) return [];
    return selectionHalos(
      this.mechanism.getLinks(),
      (link) => this.mechanism.getLinkCSSClass(link),
      this.pickedPart(),
      this.mechanism.sealedStructures()
    );
  }

  /** A part picked inside a compound, rather than a whole body. */
  pickedPart(): Link | undefined {
    const link = this.active.selectedLink;
    const whole = link && this.mechanism.getLinks().includes(link);
    return this.active.objType === 'Link' && link && !whole ? link : undefined;
  }

  /** The body a picked part was welded into. */
  compoundOf(part: Link): Link | undefined {
    return this.mechanism.getLinks().find((root) => root.id !== part.id && holds(root, part));
  }

  /** The center-of-mass glyph zooms with the body; its invisible grab stays generous. */
  comRadius(): number {
    return 0.11 * this.settings.drawingScale;
  }

  /** Where a grab on that mark lands: a 12px radius at the least. */
  comHitRadius(): number {
    return Math.max(0.16 * this.settings.drawingScale, this.pixels(12));
  }

  /** Hide grid axis labels that collide with parts or get clipped by panels/chrome. */
  axisNumberVisible(svgX: number, svgY: number): boolean {
    if (!this.axisNumberClearOfChrome(svgX, svgY)) return false;
    const clearance = Math.max(this.settings.drawingScale * 0.48, this.pixels(18));
    return isAxisNumberClear(
      svgX,
      -svgY,
      this.mechanism.getJoints(),
      this.mechanism.getLinks(),
      this.mechanism.getForces(),
      clearance,
      this.settings.drawingScale
    );
  }

  private chromeRectsCache?: {
    bounds: DOMRect;
    viewW: number;
    viewH: number;
    boxes: DOMRect[];
  };
  private chromeRectsKey = '';
  private chromeRefreshScheduled = false;

  private scheduleChromeRefresh(): void {
    if (this.chromeRefreshScheduled || typeof requestAnimationFrame === 'undefined') return;
    this.chromeRefreshScheduled = true;
    const measure = () => {
      this.chromeRefreshScheduled = false;
      const canvas = document.getElementById('canvas');
      if (!canvas) return;
      const bounds = canvas.getBoundingClientRect();
      const viewW = document.documentElement.clientWidth || bounds.right;
      const viewH = document.documentElement.clientHeight || bounds.bottom;
      const boxes: DOMRect[] = [];
      const cards = document.querySelectorAll<HTMLElement>(
        '[data-canvas-inset], .sheetHandle, .statusBar'
      );
      for (const card of cards) {
        const box = card.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) boxes.push(box);
      }
      const key =
        `${Math.round(bounds.left)},${Math.round(bounds.top)},${viewW},${viewH}|` +
        boxes
          .map(
            (b) =>
              `${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.right)},${Math.round(b.bottom)}`
          )
          .join(';');
      if (key === this.chromeRectsKey) return;
      this.chromeRectsKey = key;
      this.chromeRectsCache = { bounds, viewW, viewH, boxes };
      this.zone?.run(() => {});
    };
    if (this.zone) {
      this.zone.runOutsideAngular(() => requestAnimationFrame(measure));
    } else {
      requestAnimationFrame(measure);
    }
  }

  private chromeSnapshot(): {
    bounds: DOMRect;
    viewW: number;
    viewH: number;
    boxes: DOMRect[];
  } | null {
    this.scheduleChromeRefresh();
    return this.chromeRectsCache ?? null;
  }

  private axisNumberClearOfChrome(svgX: number, svgY: number): boolean {
    if (!this.svgGrid || typeof document === 'undefined') return true;
    const zoom = this.settings.drawingZoom;
    if (!(zoom > 0)) return true;
    const snap = this.chromeSnapshot();
    if (!snap) return true;
    const sx = snap.bounds.left + (svgX - this.svgGrid.viewBoxMinX) * zoom;
    const sy = snap.bounds.top + (svgY - this.svgGrid.viewBoxMinY) * zoom;
    const padX = 18;
    const padY = 12;
    if (sx < padX || sx > snap.viewW - padX || sy < padY || sy > snap.viewH - padY) return false;
    for (const box of snap.boxes) {
      if (
        sx >= box.left - padX &&
        sx <= box.right + padX &&
        sy >= box.top - padY &&
        sy <= box.bottom + padY
      ) {
        return false;
      }
    }
    return true;
  }

  /** What a canvas hint needs to size itself at this zoom and stay on the free canvas. */
  pillRoom() {
    const zoom = this.svgGrid ?? { scaleWithZoom: (px: number) => px };
    return {
      zoom,
      drawingScale: this.settings.drawingScale,
      clamp: (pill: CanvasPill) =>
        this.clampPill(pill, zoom.scaleWithZoom(pillWidthPx(pill.label))),
    };
  }

  clampPill(pill: CanvasPill, pillWidthModel: number): CanvasPill {
    if (!this.svgGrid || typeof document === 'undefined') return pill;
    const zoom = this.settings.drawingZoom;
    if (!(zoom > 0)) return pill;
    const canvas = document.getElementById('canvas');
    if (!canvas) return pill;
    const free = freeCanvasRect(canvas);
    return (
      clampPillToFreeCanvas(
        pill,
        pillWidthModel,
        this.svgGrid.viewBoxMinX,
        this.svgGrid.viewBoxMinY,
        zoom,
        free
      ) ?? pill
    );
  }

  /** Hide joint labels whose SVG anchor lies outside the visible canvas viewport. */
  labelInViewport(svgX: number, svgY: number): boolean {
    if (!this.svgGrid || typeof document === 'undefined') return true;
    const zoom = this.settings.drawingZoom;
    if (!(zoom > 0)) return true;
    const snap = this.chromeSnapshot();
    if (!snap) return true;
    const sx = snap.bounds.left + (svgX - this.svgGrid.viewBoxMinX) * zoom;
    const sy = snap.bounds.top + (svgY - this.svgGrid.viewBoxMinY) * zoom;
    return sx >= 10 && sx <= snap.viewW - 10 && sy >= 10 && sy <= snap.viewH - 10;
  }

  linkTagName(name: string): string {
    return displayCanvasLinkName(name);
  }

  private pixels(px: number): number {
    const zoom = this.settings.drawingZoom;
    return zoom > 0 ? px / zoom : 0;
  }

  comPaths(link: Link): string[] {
    if (!(link instanceof RealLink)) return [];
    const { x, y } = link.CoM;
    const r = this.comRadius();
    const points = [
      [x - r, y],
      [x, y + r],
      [x + r, y],
      [x, y - r],
    ];
    return points.map(([a, b], i) => {
      const [c, d] = points[(i + 1) % 4];
      return `M ${x} ${y} L ${a} ${b} A ${r} ${r} 0 0 0 ${c} ${d} Z`;
    });
  }
}
