import { coastScroll } from './scroll-coast';

describe('coastScroll', () => {
  let frames: FrameRequestCallback[];
  let next: number;
  let now: number;
  const originals = {
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    matchMedia: globalThis.matchMedia,
  };

  beforeEach(() => {
    frames = [];
    next = 0;
    now = performance.now();
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) =>
      frames.push(callback)) as typeof globalThis.requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => {
      frames[id - 1] = () => undefined;
    }) as typeof globalThis.cancelAnimationFrame;
    globalThis.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
    })) as typeof globalThis.matchMedia;
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originals.raf;
    globalThis.cancelAnimationFrame = originals.caf;
    globalThis.matchMedia = originals.matchMedia;
  });

  /** A scroller with `room` px to scroll through, clamped as a browser clamps it. */
  function scroller(room: number): HTMLElement {
    let top = 0;
    return {
      get scrollTop() {
        return top;
      },
      set scrollTop(value: number) {
        top = Math.max(0, Math.min(room, value));
      },
    } as HTMLElement;
  }

  /** Run the frames asked for, 16 ms apart, until none is or `limit` have run. */
  function run(limit = 1000): number {
    let ran = 0;
    for (; next < frames.length && ran < limit; next++, ran++) {
      now += 16;
      frames[next](now);
    }
    return ran;
  }

  it('carries the content on after a flick, slowing to a stop', () => {
    const el = scroller(10000);
    coastScroll(el, 1);
    const ran = run();
    expect(el.scrollTop).toBeGreaterThan(300);
    expect(el.scrollTop).toBeLessThan(600);
    expect(ran).toBeLessThan(1000);
  });

  it('stops at the end of the content', () => {
    const el = scroller(50);
    coastScroll(el, 2);
    expect(run()).toBeLessThan(10);
    expect(el.scrollTop).toBe(50);
  });

  it('stops when the next finger lands', () => {
    const el = scroller(10000);
    const stop = coastScroll(el, 1);
    run(3);
    const where = el.scrollTop;
    stop();
    run();
    expect(el.scrollTop).toBe(where);
  });
});
