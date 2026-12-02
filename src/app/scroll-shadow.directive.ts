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
    box.classList.toggle('can-scroll-down', remaining > 2);
  };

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
