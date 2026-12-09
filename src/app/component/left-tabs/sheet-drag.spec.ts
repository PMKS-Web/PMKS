import { SheetDrag, SheetDragHost } from './sheet-drag';

function hostAt(current: number): SheetDragHost & { followed: number[]; released?: number[] } {
  const host = {
    followed: [] as number[],
    released: undefined as number[] | undefined,
    current: () => current,
    bounds: () => ({ min: 200, max: 400 }),
    follow: (px: number) => host.followed.push(px),
    release: (px: number, speed: number) => (host.released = [px, speed]),
  };
  return host;
}

describe('SheetDrag', () => {
  it('leaves a press that never passes the slop to whatever it landed on', () => {
    const host = hostAt(300);
    const drag = new SheetDrag(host);
    drag.start(500, 0);
    drag.move(505, 10);
    expect(drag.end(505, 20)).toBe(false);
    expect(host.followed).toEqual([]);
    expect(host.released).toBeUndefined();
  });

  // Measured from where the drag was recognized, so the card does not jump by
  // the slop the moment it starts to follow.
  it('follows the finger one to one once it is a drag', () => {
    const host = hostAt(300);
    const drag = new SheetDrag(host);
    drag.start(500, 0);
    drag.move(490, 16);
    drag.move(450, 32);
    expect(host.followed).toEqual([300 + 10 - SheetDrag.SLOP_PX, 300 + 50 - SheetDrag.SLOP_PX]);
  });

  it('takes up a card caught mid-slide from where it is when the drag begins', () => {
    let current = 300;
    const host = { ...hostAt(0), current: () => current };
    const followed: number[] = [];
    host.follow = (px: number) => followed.push(px);
    const drag = new SheetDrag(host);
    drag.start(500, 0);
    // Still sliding while the finger is inside the slop.
    current = 330;
    drag.move(505, 16);
    drag.move(520, 32);
    expect(followed).toEqual([330 - (20 - SheetDrag.SLOP_PX)]);
  });

  it('gives a little past either end instead of stopping dead', () => {
    const host = hostAt(400);
    const drag = new SheetDrag(host);
    drag.start(500, 0);
    drag.move(400, 16);
    drag.move(300, 32);
    const [first, second] = host.followed;
    expect(first).toBeGreaterThan(400);
    expect(second).toBeGreaterThan(first);
    expect(second - first).toBeLessThan(100);
  });

  // A map app's sheet: grown to its tallest, the same finger scrolls on.
  it('hands what is past the tallest height to the host when it takes it', () => {
    const host = hostAt(380);
    const spent: number[] = [];
    host.overflow = (excess: number) => (spent.push(excess), true);
    const drag = new SheetDrag(host);
    drag.start(500, 0);
    drag.move(400, 16);
    drag.move(480, 32);
    expect(host.followed).toEqual([400, 380 + 20 - SheetDrag.SLOP_PX]);
    expect(spent[0]).toBe(380 + 100 - SheetDrag.SLOP_PX - 400);
    expect(spent[1]).toBe(0);
  });

  it('reports the release height and speed, upward negative', () => {
    const host = hostAt(300);
    const drag = new SheetDrag(host);
    drag.start(500, 0);
    drag.move(480, 20);
    drag.move(440, 40);
    expect(drag.end(420, 60)).toBe(true);
    const [px, speed] = host.released!;
    expect(px).toBe(300 + 80 - SheetDrag.SLOP_PX);
    expect(speed).toBeLessThan(0);
  });
});
