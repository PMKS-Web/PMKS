import { Coord } from '../model/coord';

/**
 * Where the canvas's own top-left corner is on screen.
 *
 * The pan-zoom matrix maps the drawing into the canvas, not into the window,
 * so a client pixel is taken from this corner before it goes through it. The
 * corner is the window's today, but nothing about the conversions should
 * depend on that: an iPhone layout that laid the canvas past the window's
 * edges (#396, withdrawn) put every tap 80px off until they went through it.
 * The canvas moves on screen only when the page scrolls or the window changes
 * size, so the corner is measured again then and not on every pointer move.
 *
 * One object for the page rather than a service: there is one canvas, and the
 * conversions that need it are called from services that specs build in
 * injectors of their own, or without a constructor at all.
 */
class CanvasOrigin {
  private corner?: Coord;
  private listening = false;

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
    if (typeof document === 'undefined') return new Coord(0, 0);
    this.listen();
    const canvas = document.getElementById('canvas');
    // Not kept until there is a canvas to measure: it is not yet anywhere.
    if (!canvas) return new Coord(0, 0);
    const box = canvas.getBoundingClientRect();
    this.corner = new Coord(box.left, box.top);
    return this.corner;
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    const forget = (): void => this.forget();
    window.addEventListener('scroll', forget, { passive: true });
    window.addEventListener('resize', forget, { passive: true });
  }
}

/** The page's canvas corner. */
export const canvasOrigin = new CanvasOrigin();
