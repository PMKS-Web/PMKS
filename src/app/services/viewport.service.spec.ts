import { TestBed } from '@angular/core/testing';
import { ViewportService } from './viewport.service';

type MediaMock = {
  matches: boolean;
  listeners: Set<(event: MediaQueryListEvent) => void>;
};

function stubMatchMedia(initial: Record<string, boolean>) {
  const queries = new Map<string, MediaMock>();
  const origMatchMedia = window.matchMedia;
  const origMaxTouchPoints = Object.getOwnPropertyDescriptor(Navigator.prototype, 'maxTouchPoints');

  window.matchMedia = vi.fn((query: string) => {
    let state = queries.get(query);
    if (!state) {
      state = { matches: initial[query] ?? false, listeners: new Set() };
      queries.set(query, state);
    }
    const list = {
      media: query,
      get matches() {
        return state!.matches;
      },
      addEventListener: (_: string, fn: (event: MediaQueryListEvent) => void) =>
        state!.listeners.add(fn),
      removeEventListener: (_: string, fn: (event: MediaQueryListEvent) => void) =>
        state!.listeners.delete(fn),
    };
    return list as unknown as MediaQueryList;
  });

  const setMatches = (query: string, matches: boolean) => {
    const state = queries.get(query);
    if (!state) return;
    state.matches = matches;
    for (const fn of state.listeners) fn({ matches, media: query } as MediaQueryListEvent);
  };

  const restore = () => {
    window.matchMedia = origMatchMedia;
    if (origMaxTouchPoints) {
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', origMaxTouchPoints);
    }
    document.documentElement.classList.remove('touch-device');
  };

  return { setMatches, restore };
}

describe('ViewportService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('keeps desktop mode on a touchscreen laptop whose primary pointer is fine', () => {
    const env = stubMatchMedia({
      '(max-width: 600px)': false,
      '(max-height: 700px)': false,
      '(pointer: coarse)': false,
      '(any-pointer: coarse)': true,
    });
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', {
      configurable: true,
      get: () => 10,
    });
    try {
      const viewport = TestBed.inject(ViewportService);
      expect(viewport.isPhone()).toBe(false);
      expect(viewport.isTouch()).toBe(false);
      expect(document.documentElement.classList.contains('touch-device')).toBe(false);
    } finally {
      env.restore();
    }
  });

  it('tracks primary coarse pointer changes for tablets and 2-in-1s', () => {
    const env = stubMatchMedia({
      '(max-width: 600px)': false,
      '(max-height: 700px)': false,
      '(pointer: coarse)': true,
    });
    try {
      const viewport = TestBed.inject(ViewportService);
      expect(viewport.isTouch()).toBe(true);
      expect(document.documentElement.classList.contains('touch-device')).toBe(true);

      env.setMatches('(pointer: coarse)', false);
      expect(viewport.isTouch()).toBe(false);
      expect(document.documentElement.classList.contains('touch-device')).toBe(false);
    } finally {
      env.restore();
    }
  });
});
