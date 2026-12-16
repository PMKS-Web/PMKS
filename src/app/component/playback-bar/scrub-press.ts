import { snapsToStart } from '../../model/scrub-snap';
import { RailTouch } from './rail-touch';

/** What a press on a row's handle may do to the row. */
export interface ScrubPressHost {
  /** Move the row's machine to a fraction of its input's travel. */
  seekAlong(along: number): void;
  /** Land the row's machine exactly on its start pose. */
  seekToStart(): void;
  /** Where the row's handle sits now, on its 0-1000 track. */
  scrub(): number;
  /** Where the row's start sits on that track, if it has one. */
  seat(): number | undefined;
}

/**
 * One pointer press on a row's handle, from the press until it has settled.
 *
 * A handle that comes to rest a few pixels from its seat means the start. A
 * press that moves nothing commits nothing, so no `change` comes to settle it,
 * and a handle resting a pixel from its seat would stay there. The release is
 * therefore also heard on the window -- anywhere, since the press may have
 * left the track -- and settled a turn later, once any `change` the release
 * does fire has settled it first. Only the pointer that pressed counts: another
 * finger lifting elsewhere is not this handle's release.
 *
 * Only a pointer snaps. An arrow key moves one step from the seat, which is
 * inside the snap band, so snapping keyboard steps would hold the handle in the
 * seat for good: a key press says the next `change` is not a release.
 */
export class ScrubPress {
  private held = true;
  private readonly listening = new AbortController();
  private touch?: RailTouch;

  constructor(
    private readonly input: HTMLInputElement,
    pressed: PointerEvent,
    private readonly host: ScrubPressHost
  ) {
    const signal = this.listening.signal;
    this.touch = RailTouch.watch(pressed, signal, {
      seek: (value) => host.seekAlong(value / 1000),
      restore: () => {
        input.value = String(host.scrub());
        this.held = false;
      },
    });
    const lifted = (event: Event) => {
      if ((event as PointerEvent).pointerId !== pressed.pointerId) return;
      this.listening.abort();
      this.touch?.ended(event.type === 'pointerup');
      this.touch = undefined;
      setTimeout(() => this.settle());
    };
    window.addEventListener('pointerup', lifted, { signal });
    window.addEventListener('pointercancel', lifted, { signal });
  }

  /** The range took a value. False when this press keeps it from the machine. */
  passes(value: number): boolean {
    return !this.touch?.holds(value);
  }

  /** A key moved the handle, so the next `change` is not a release. */
  keyed(): void {
    this.held = false;
  }

  /**
   * The range committed. `change` rather than `pointerup` because a range
   * commits on release wherever the pointer is, mouse or finger.
   */
  committed(): void {
    // A tap still waiting on its direction lands first, so the snap below
    // judges the place it landed.
    this.touch?.ended(true);
    this.settle();
  }

  /** Stop listening for this press's release. */
  abandon(): void {
    this.listening.abort();
  }

  /**
   * Snap a released handle to the start if it came to rest beside its seat.
   * The handle is put in the seat too, because the binding will not move it --
   * the row's value may well not have changed.
   */
  private settle(): void {
    if (!this.held) return;
    this.held = false;
    const seat = this.host.seat();
    if (snapsToStart(Number(this.input.value), seat, this.input.getBoundingClientRect().width)) {
      this.input.value = String(seat ?? 0);
      this.host.seekToStart();
    }
  }
}
