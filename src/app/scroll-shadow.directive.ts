import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';

/**
 * Say when a scrolling card has something above it, out of sight.
 *
 * These cards keep their title in place and scroll everything else under it,
 * so a card scrolled off its own top read as a card that simply started
 * there: the first setting ran up beneath the title and was gone, leaving
 * white space that looked like the top of the panel rather than the middle of
 * it. The host carries a `scrolled` class while there is anything above, and
 * the card's own stylesheet says what to do about it -- which is a shadow
 * under the title, cast onto whatever is passing beneath.
 *
 * The listener is bound outside Angular. Through the template it would run
 * change detection for every frame of every scroll, on panels that hold a
 * hundred controls; nothing here needs the framework, since it is one class on
 * the element being scrolled.
 */
@Directive({
  selector: '[appScrollShadow]',
})
export class ScrollShadowDirective implements AfterViewInit, OnDestroy {
  private zone = inject(NgZone);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;
  private rafId = 0;

  private readonly update = () => {
    const box = this.host.nativeElement;
    box.classList.toggle('scrolled', box.scrollTop > 1);
    const remaining = box.scrollHeight - box.clientHeight - box.scrollTop;
    box.classList.toggle('can-scroll-down', remaining > 14);
    if (remaining > 14) this.matchFadeToWhatIsUnderIt(box);
  };

  private fadeTo = '';

  /**
   * The color the "more below" fade ends in: whatever its foot is over.
   *
   * The fade is painted over the content, so it has to name a color to fade
   * into, and the card's white was wrong over an open graph, whose section is
   * tinted: it drew a pale band across the readings. A mask would fade into
   * whatever is there without naming it, but the scrolling box is the card
   * itself here, and a mask fades the card's own background and shadow too.
   * So the fade is told, on each scroll, the background of the row it covers.
   * The fade takes no pointer, so the point under it answers with the row.
   */
  private matchFadeToWhatIsUnderIt(box: HTMLElement): void {
    const rect = box.getBoundingClientRect();
    // The fade stands on the box's bottom padding, so the row it covers is
    // just above that.
    const foot = rect.bottom - parseFloat(getComputedStyle(box).paddingBottom) - 4;
    const under = document.elementFromPoint(rect.left + rect.width / 2, foot);
    if (!under || !box.contains(under)) return;
    // Layers from the row outward, until one is opaque: a section's tint is a
    // wash over the card, and fading into the wash alone would let the
    // readings show through it.
    const layers: Rgba[] = [];
    for (let at: Element | null = under; at; at = at.parentElement) {
      const layer = parseRgba(getComputedStyle(at).backgroundColor);
      if (layer && layer[3] > 0) layers.push(layer);
      if ((layer && layer[3] >= 1) || at === box) break;
    }
    if (!layers.length) return;
    const color = composite(layers);
    if (!color || color === this.fadeTo) return;
    this.fadeTo = color;
    box.style.setProperty('--scroll-fade-to', color);
  }

  private readonly scheduleUpdate = () => {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      this.update();
    });
  };

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      const box = this.host.nativeElement;
      box.addEventListener('scroll', this.update, { passive: true });
      box.addEventListener('transitionend', this.scheduleUpdate, { passive: true });
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(this.scheduleUpdate);
        this.resizeObserver.observe(box);
      }
      if (typeof MutationObserver !== 'undefined') {
        this.mutationObserver = new MutationObserver(this.scheduleUpdate);
        this.mutationObserver.observe(box, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'style', 'hidden'],
        });
      }
      this.scheduleUpdate();
    });
  }

  ngOnDestroy(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.host.nativeElement.removeEventListener('scroll', this.update);
    this.host.nativeElement.removeEventListener('transitionend', this.scheduleUpdate);
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
  }
}

type Rgba = [number, number, number, number];

/** A computed `rgb()` or `rgba()` as four numbers; anything else is unread. */
function parseRgba(color: string): Rgba | null {
  const parts = /^rgba?\(([^)]+)\)$/
    .exec(color)?.[1]
    .split(/[\s,/]+/)
    .filter(Boolean);
  if (!parts || parts.length < 3) return null;
  const [r, g, b, a = '1'] = parts;
  return [+r, +g, +b, parseFloat(a)];
}

/** The layers, innermost first, laid over each other and over white. */
function composite(layers: Rgba[]): string {
  let [r, g, b] = [255, 255, 255];
  for (const [lr, lg, lb, la] of [...layers].reverse()) {
    r = lr * la + r * (1 - la);
    g = lg * la + g * (1 - la);
    b = lb * la + b * (1 - la);
  }
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}
