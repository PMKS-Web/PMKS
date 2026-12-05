import { NgZone } from '@angular/core';

/** How long one slice may hold the page: a third of a frame at 60 Hz. */
const SLICE_MS = 6;

/**
 * Run work a few milliseconds at a time, between frames, outside Angular.
 *
 * For an answer the page can show a moment later but should not stop for: the
 * whole of a large drawing's force analysis, the rates at every sample of its
 * cycle. `step` does one small piece and says whether there is more. Before
 * every slice, `stillWanted` is asked whether the answer is still the one
 * wanted, so work for a drawing that has since changed is dropped. `done` runs
 * once, inside the zone, so that one pass of change detection reads what the
 * slices left behind.
 *
 * Without a zone (the test harnesses build their own injectors), the slices
 * simply run on their timers.
 */
export function runInIdleSlices(
  zone: NgZone | null,
  step: () => boolean,
  stillWanted: () => boolean,
  done: () => void
): void {
  const slice = () => {
    if (!stillWanted()) return;
    const until = performance.now() + SLICE_MS;
    let more = true;
    while (more && performance.now() < until) more = step();
    if (more) {
      setTimeout(slice);
      return;
    }
    if (zone) zone.run(done);
    else done();
  };
  if (zone) zone.runOutsideAngular(() => setTimeout(slice));
  else setTimeout(slice);
}
