import { DestroyRef, Injectable, inject } from '@angular/core';
import { Coord } from '../model/coord';

/**
 * Where the canvas's own top-left corner is on screen.
 *
 * The pan-zoom matrix maps the drawing into the canvas, not into the window,
 * so a client pixel is taken from this corner before it goes through it. On a
 * desk the corner is the window's, and on an iPhone it is a runway's length
 * above the screen (`CanvasRunwayService`), which is what lets the grid run
 * under Safari's bars. The canvas moves on screen only when the page scrolls
 * or the window changes size, so the corner is measured again then and not on
 * every pointer move.
 */
@Injectable({ providedIn: 'root' })
export class CanvasOriginService {
  private corner?: Coord;
  private readonly forgetIt = (): void => this.forget();

  constructor() {
    window.addEventListener('scroll', this.forgetIt, { passive: true });
    window.addEventListener('resize', this.forgetIt, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', this.forgetIt);
      window.removeEventListener('resize', this.forgetIt);
    });
  }

  /** The canvas has moved: measure it again when next asked. */
  forget(): void {
    this.corner = undefined;
  }

  /** A client pixel, in the canvas's own pixels: the space svg-pan-zoom zooms about. */
  toCanvas(client: { x: number; y: number }): Coord {
    const corner = this.measure();
    return new Coord(client.x - corner.x, client.y - corner.y);
  }

  /** A canvas pixel, in client pixels. */
  toClient(inCanvas: { x: number; y: number }): Coord {
    const corner = this.measure();
    return new Coord(inCanvas.x + corner.x, inCanvas.y + corner.y);
  }

  private measure(): Coord {
    if (this.corner) return this.corner;
    const canvas = document.getElementById('canvas');
    // Not kept until there is a canvas to measure: it is not yet anywhere.
    if (!canvas) return new Coord(0, 0);
    const box = canvas.getBoundingClientRect();
    this.corner = new Coord(box.left, box.top);
    return this.corner;
  }
}
