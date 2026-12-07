import { DestroyRef, Injectable, Injector, effect, inject } from '@angular/core';
import { ViewportService } from './viewport.service';
import { SvgGridService } from './svg-grid.service';
import { canvasOrigin } from './canvas-origin';
import { showRunwayReadout } from './runway-readout';

/** How far the canvas reaches past each edge of the screen, in CSS pixels. */
export const RUNWAY_PX = 80;

/** What the page's class is while the canvas is on its runway. */
const RUNWAY_CLASS = 'canvasRunway';

/**
 * A value in localStorage that turns the runway on in any browser, so a
 * desktop Playwright run can check the app on it. iOS Safari needs nothing.
 */
const FORCE_KEY = 'pmksCanvasRunway';

/** The keyboard is up when the window has lost more than this much height to it. */
const KEYBOARD_PX = 80;

/**
 * The grid under an iPhone browser's bars (#396).
 *
 * iOS 26 Safari floats its status bar and its address bar over the page, and
 * paints what the page has there, but only *ordinary* page content: anything
 * fixed, and the whole app lives in a fixed body (#298), is clipped to the
 * strip between them, so the grid stopped dead a finger's width from each edge
 * over a white band. Measured on the hardware (`docs/short-notes.md`), the one
 * arrangement that reaches under both is a runway: the canvas is page content
 * a screen tall plus `RUNWAY_PX` above and below, and the page is held
 * scrolled to the top margin, so there is drawing above the status bar's edge
 * and below the address bar's.
 *
 * The page cannot be scrolled by a finger (its root is `overflow: hidden`; its
 * body is `visible`, so it does not clip the canvas), and anything that
 * scrolls it anyway is put back -- except the keyboard, which scrolls the page
 * to the field it is for. While a field has focus the
 * app goes back to its fixed layout, which is the one the keyboard handling
 * was built and measured on, and the drawing is panned by however far the
 * canvas moved so it does not jump.
 */
@Injectable({ providedIn: 'root' })
export class CanvasRunwayService {
  private readonly viewport = inject(ViewportService);
  private readonly grid = inject(SvgGridService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private on = false;
  private suspended = false;

  /** Watch for the phone layout, and lay the canvas on its runway while it lasts. */
  start(): void {
    showRunwayReadout();
    if (typeof window === 'undefined' || !wanted()) return;
    effect(
      () => {
        if (this.viewport.isPhone()) this.engage();
        else this.release();
      },
      { injector: this.injector }
    );
    this.destroyRef.onDestroy(() => this.release());
  }

  private engage(): void {
    if (this.on) return;
    this.on = true;
    const root = document.documentElement;
    root.style.setProperty('--runway', `${RUNWAY_PX}px`);
    // The screen's long side, whichever way the phone is held, so a turn of
    // the phone never shows the canvas's end.
    root.style.setProperty(
      '--runway-canvas',
      `${Math.max(screen.width, screen.height) + 2 * RUNWAY_PX}px`
    );
    this.measureFoot();
    this.lay(true);
    window.addEventListener('resize', this.measureFoot, { passive: true });
    window.addEventListener('scroll', this.settle, { passive: true });
    window.visualViewport?.addEventListener('resize', this.onViewport);
    document.addEventListener('focusin', this.onFocus);
    document.addEventListener('focusout', this.onBlur);
  }

  private release(): void {
    if (!this.on) return;
    this.on = false;
    window.removeEventListener('resize', this.measureFoot);
    window.removeEventListener('scroll', this.settle);
    window.visualViewport?.removeEventListener('resize', this.onViewport);
    document.removeEventListener('focusin', this.onFocus);
    document.removeEventListener('focusout', this.onBlur);
    this.lay(false);
    document.documentElement.style.removeProperty('--runway');
    document.documentElement.style.removeProperty('--runway-canvas');
    document.documentElement.style.removeProperty('--runway-foot');
  }

  /**
   * How far the browser's bottom bar covers below the window, published as
   * `--runway-foot` for the sheet to run on under it. The window is the strip
   * between the bars, so it is the screen's height, the way the phone is held,
   * less the window and the status bar above it. While the keyboard is up the
   * runway is off and this is not read.
   */
  private readonly measureFoot = (): void => {
    if (keyboardUp()) return;
    const long = Math.max(screen.width, screen.height);
    const short = Math.min(screen.width, screen.height);
    const tall = window.innerHeight >= window.innerWidth ? long : short;
    const foot = Math.max(0, tall - window.innerHeight - safeTop());
    document.documentElement.style.setProperty('--runway-foot', `${Math.round(foot)}px`);
  };

  /**
   * Put the canvas on the runway or take it off, panning the drawing by the
   * distance the canvas moved on screen, so what the reader sees stays put.
   */
  private lay(onRunway: boolean): void {
    const before = canvasTop();
    document.documentElement.classList.toggle(RUNWAY_CLASS, onRunway);
    // Over the inline `hidden !important` in index.html, which only an inline
    // value can beat: on the runway a hidden body cuts the canvas off at the
    // window's edges in Safari (styles.scss says why).
    document.body.style.setProperty('overflow', onRunway ? 'visible' : 'hidden', 'important');
    this.scrollTo(onRunway ? RUNWAY_PX : 0, before);
  }

  /**
   * Scroll the page to `y`, holding the drawing still across it. Until the
   * canvas is built the page is too short to scroll, so it is asked again each
   * frame until it gets there (a few frames, at boot).
   */
  private scrollTo(y: number, before = canvasTop(), tries = 120): void {
    window.scrollTo(0, y);
    const after = canvasTop();
    if (before !== undefined && after !== undefined) this.holdDrawingStill(after - before);
    if (Math.round(window.scrollY) === y || tries <= 0) return;
    requestAnimationFrame(() => {
      if (this.on && !this.suspended && y === RUNWAY_PX) this.scrollTo(y, canvasTop(), tries - 1);
    });
  }

  /** Anything but the keyboard that scrolls the page is put back. */
  private readonly settle = (): void => {
    if (!this.on || this.suspended || keyboardUp()) return;
    if (Math.round(window.scrollY) !== RUNWAY_PX || window.scrollX !== 0) {
      this.scrollTo(RUNWAY_PX);
    }
  };

  private readonly onViewport = (): void => {
    setTimeout(this.settle, 50);
  };

  private readonly onFocus = (event: FocusEvent): void => {
    if (!this.on || this.suspended || !typesText(event.target)) return;
    this.suspended = true;
    this.lay(false);
  };

  private readonly onBlur = (event: FocusEvent): void => {
    if (!this.on || !this.suspended || typesText(event.relatedTarget)) return;
    this.suspended = false;
    // After the keyboard has gone, or the page would be laid out against a
    // window it is still sharing.
    setTimeout(() => {
      if (this.on && !this.suspended) this.lay(true);
    }, 0);
  };

  /**
   * The canvas moved `dy` client pixels on screen: pan the drawing back by as
   * much, so the reader sees nothing move. Not a view anyone chose; a view
   * someone did choose is held as the drawing's place on screen, which this
   * leaves where it was.
   */
  private holdDrawingStill(dy: number): void {
    canvasOrigin.forget();
    const view = this.grid.panZoomObject;
    if (!view || dy === 0) return;
    this.grid.ourOwnMove(() => view.panBy({ x: 0, y: -dy }));
  }
}

/** Whether the runway is for this browser: an iPhone's (WebKit), in a tab. */
function wanted(): boolean {
  try {
    if (localStorage.getItem(FORCE_KEY) === 'on') return true;
  } catch {
    // A private window: decided by the browser alone.
  }
  const webkitTouch = typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none');
  const installed = window.matchMedia?.('(display-mode: standalone)').matches;
  return webkitTouch && !installed;
}

/** The status bar's height, which the page is told as a safe-area inset. */
function safeTop(): number {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:absolute;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top,0px)';
  document.body.append(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height;
}

function canvasTop(): number | undefined {
  return document.getElementById('canvas')?.getBoundingClientRect().top;
}

function keyboardUp(): boolean {
  const view = window.visualViewport;
  return !!view && window.innerHeight - view.height > KEYBOARD_PX;
}

/** Whether focus on this brings up a keyboard. */
function typesText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return (
    target instanceof HTMLInputElement &&
    !/^(button|checkbox|radio|range|submit|reset|file|color)$/.test(target.type)
  );
}
