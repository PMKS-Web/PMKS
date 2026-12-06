import { rubberBand } from '../../model/sheet-heights';

/**
 * A vertical drag that resizes the phone's bottom card (#396).
 *
 * The card follows the finger one to one between its Small and Full heights,
 * and gives a little, less and less, past either end; on release
 * the host settles it on one of its three heights, given where the finger let
 * go and how fast it was moving. A press that never travels past the slop is
 * not a drag, and its click is left to whatever it landed on.
 */
export interface SheetDragHost {
  /** How tall the card is now, in CSS pixels. */
  current(): number;
  /** How far the card may be dragged: its Small and Full heights. */
  bounds(): { min: number; max: number };
  /** Hold the card at this height while the finger moves. */
  follow(px: number): void;
  /** The finger let go at this height, moving at `speed` px/ms (negative is upward). */
  release(px: number, speed: number): void;
  /**
   * How far the finger is past the tallest height, on every move (0 when it
   * is not). Returns whether the host spends it, scrolling the card's content
   * on in the same gesture as a map app's sheet does, in place of the card
   * giving past its end.
   */
  overflow?(excess: number): boolean;
}

export class SheetDrag {
  /** How far a finger moves before it is a drag rather than a press. */
  static readonly SLOP_PX = 8;
  /** How much of the gesture's end its speed is read from. */
  private static readonly SPEED_WINDOW_MS = 90;

  private startY = 0;
  private startPx = 0;
  private height = 0;
  private live = false;
  private claimed = false;
  private samples: { y: number; t: number }[] = [];

  constructor(private readonly host: SheetDragHost) {}

  /** Whether the gesture in flight has become a drag. */
  get dragging(): boolean {
    return this.claimed;
  }

  start(y: number, time: number): void {
    this.startY = y;
    this.startPx = this.host.current();
    this.height = this.startPx;
    this.live = true;
    this.claimed = false;
    this.samples = [{ y, t: time }];
  }

  /** Follow the finger. Returns whether the gesture is a drag. */
  move(y: number, time: number): boolean {
    if (!this.live) return false;
    if (!this.claimed && Math.abs(y - this.startY) > SheetDrag.SLOP_PX) {
      this.claimed = true;
      // Measured from where the drag was recognized, so the card does not jump
      // by the slop the moment it starts to follow.
      this.startY += Math.sign(y - this.startY) * SheetDrag.SLOP_PX;
      // And from the height the card has then: one caught while it slides
      // has gone on sliding through the slop, and would jump back to where
      // the finger first touched it.
      this.startPx = this.host.current();
    }
    const dy = y - this.startY;
    this.samples.push({ y, t: time });
    if (this.samples.length > 12) this.samples.shift();
    if (this.claimed) {
      const { min, max } = this.host.bounds();
      const wanted = this.startPx - dy;
      const spent = this.host.overflow?.(Math.max(0, wanted - max)) ?? false;
      this.height =
        wanted > max
          ? max + (spent ? 0 : rubberBand(wanted - max))
          : wanted < min
            ? min - rubberBand(min - wanted)
            : wanted;
      this.host.follow(this.height);
    }
    return this.claimed;
  }

  /** Let go of the gesture without deciding anything: something else took it. */
  abandon(): void {
    this.live = false;
    this.claimed = false;
  }

  /** Let go. Returns whether the gesture was a drag, so its click is ignored. */
  end(y: number, time: number): boolean {
    if (!this.live) return false;
    this.move(y, time);
    this.live = false;
    if (!this.claimed) return false;
    this.claimed = false;
    this.host.release(this.height, this.speed(time));
    return true;
  }

  private speed(now: number): number {
    const recent = this.samples.filter((s) => now - s.t <= SheetDrag.SPEED_WINDOW_MS);
    if (recent.length < 2) return 0;
    const first = recent[0];
    const last = recent[recent.length - 1];
    return (last.y - first.y) / Math.max(1, last.t - first.t);
  }
}
