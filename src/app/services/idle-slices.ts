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

/** The owner each queued `afterThisTask` job will run for: the latest asked. */
const queued = new Map<(owner: never) => void, object>();

/**
 * Run `work` once after this task, for the latest `owner` that asked.
 *
 * One timer per job, however many times it is asked for before it fires, and
 * only the latest owner kept for it. A spec that rebuilds hundreds of drawings
 * in one synchronous run never lets a timer fire: a timer per rebuild, each
 * closing over its service, kept every one of those services and its solved
 * mechanisms alive, and the worker ran out of memory. A `WeakRef` does not
 * help there, because V8 keeps a new one's target until the job ends, and that
 * run is one long job. In the app there is one owner, so the latest is the
 * only one.
 */
export function afterThisTask<T extends object>(owner: T, work: (owner: T) => void): void {
  const waiting = queued.has(work);
  queued.set(work, owner);
  if (waiting) return;
  setTimeout(() => {
    const latest = queued.get(work) as T | undefined;
    queued.delete(work);
    if (latest) work(latest);
  });
}
