/**
 * A press that began a link or a cylinder from an armed Add tool (#396).
 *
 * Such a press owns the pointer: the canvas does not pan under it, so a finger
 * dragged from the first point draws the part rather than sliding the grid
 * away -- which is what a reader on a phone tries first, and what used to
 * leave the bar hanging off a canvas that had moved. If the press travels,
 * its release is the second click; if it does not, the tool waits for one, as
 * it always has.
 */
export class CreationStroke {
  private held = false;
  /** Said when a stroke from the part's own first joint comes up without travelling. */
  private onMiss?: () => void;

  /** Whether a stroke has the pointer, which the pan guard asks. */
  get live(): boolean {
    return this.held;
  }

  /**
   * `onMiss` is for a press on the joint the part starts from: a drag from it
   * draws the part, and a tap on it is a second click that cannot finish it.
   */
  begin(onMiss?: () => void): void {
    this.held = true;
    this.onMiss = onMiss;
  }

  /** Every way out of a gesture that is not this stroke's own release. */
  drop(): void {
    this.held = false;
    this.onMiss = undefined;
  }

  /**
   * The pointer came up. Returns whether that release finishes the part --
   * true only for a stroke that travelled while the gesture is still open.
   */
  release(travelled: boolean, open: boolean): boolean {
    const was = this.held;
    const miss = this.onMiss;
    this.drop();
    if (was && !travelled) miss?.();
    return was && travelled && open;
  }
}
