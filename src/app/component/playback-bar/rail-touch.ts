/** What a finger on a rail may do to the row it is on. */
export interface RailTouchHost {
  /** Move the row's machine to a value on the rail's 0-1000 track. */
  seek(value: number): void;
  /** Put the handle back where the machine is, and let the press go unsettled. */
  restore(): void;
}

/**
 * A finger on a transport rail, holding its values until it has shown which
 * way it is going.
 *
 * A range input takes a value the moment a finger lands, and `touch-action`
 * cannot stop that, so a swipe meant to scroll the rows would seek the machine
 * under it. Sideways is a scrub; up or down puts the handle back and leaves the
 * swipe to the rows; a tap that never showed a direction lands where it was
 * tapped, as a click does.
 */
export class RailTouch {
  /** How far a finger goes before its direction counts, in px. */
  static readonly SLOP_PX = 8;

  private way?: 'along' | 'across';
  private waiting?: number;

  /**
   * Start watching a press if it is a finger's, until `signal` aborts. A mouse
   * or a pen says which way it is going by moving the handle, so it gets none.
   */
  static watch(
    pressed: PointerEvent,
    signal: AbortSignal,
    host: RailTouchHost
  ): RailTouch | undefined {
    if (pressed.pointerType !== 'touch') return undefined;
    const touch = new RailTouch(pressed.clientX, pressed.clientY, host);
    const follow = (event: Event) => {
      const { pointerId, clientX, clientY } = event as PointerEvent;
      if (pointerId === pressed.pointerId) touch.moved(clientX, clientY);
    };
    window.addEventListener('pointermove', follow, { signal });
    return touch;
  }

  constructor(
    private readonly x: number,
    private readonly y: number,
    private readonly host: RailTouchHost
  ) {}

  /** The range took a value. True when this finger keeps it from the machine. */
  holds(value: number): boolean {
    if (this.way === 'across') {
      this.host.restore();
      return true;
    }
    if (this.way) return false;
    this.waiting = value;
    return true;
  }

  /** The finger moved; once it has gone far enough, it has a direction. */
  moved(x: number, y: number): void {
    if (this.way) return;
    const dx = Math.abs(x - this.x);
    const dy = Math.abs(y - this.y);
    if (Math.max(dx, dy) < RailTouch.SLOP_PX) return;
    this.way = dx >= dy ? 'along' : 'across';
    if (this.way === 'across') this.host.restore();
    else if (this.waiting !== undefined) this.host.seek(this.waiting);
  }

  /** The finger left: lifted, or taken by the browser for a scroll. */
  ended(lifted: boolean): void {
    if (this.way) return;
    // Settled either way, so a second report of the same release does nothing.
    this.way = lifted ? 'along' : 'across';
    if (lifted && this.waiting !== undefined) this.host.seek(this.waiting);
    else if (!lifted) this.host.restore();
  }
}
