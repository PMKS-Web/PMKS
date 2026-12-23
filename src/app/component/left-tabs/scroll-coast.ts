/**
 * The share of its speed scrolled content keeps each millisecond once the
 * finger is off it: the rate a page's own scroll slows at.
 */
const DECAY_PER_MS = 0.998;
/** The speed, in px/ms, below which coasting content has stopped. */
const MIN_SPEED = 0.02;

/**
 * Let content scrolled by the phone card's hand-off (#396) coast on after the
 * finger lets go, as it would had the page scrolled it, rather than stop dead
 * under a flick. `speed` is in px/ms, positive scrolling further down the
 * content. Returns what stops it early: the next finger on the card.
 */
export function coastScroll(scroller: HTMLElement, speed: number): () => void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => undefined;
  let frame: number | undefined;
  let last = performance.now();
  const step = (now: number): void => {
    const dt = Math.min(32, now - last);
    last = now;
    speed *= Math.pow(DECAY_PER_MS, dt);
    const before = scroller.scrollTop;
    scroller.scrollTop = before + speed * dt;
    // At the end of the content, there is nowhere left to coast.
    const stuck = speed * dt >= 0.5 && Math.abs(scroller.scrollTop - before) < 0.5;
    frame = speed > MIN_SPEED && !stuck ? requestAnimationFrame(step) : undefined;
  };
  frame = requestAnimationFrame(step);
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
}
