import {
  MIN_GAP_PX,
  rubberBand,
  settleHeight,
  sheetFloat,
  sheetHeights,
  SheetMetrics,
  stopsOf,
  tappedHeight,
  typingHeight,
} from './sheet-heights';

// A 390x664 phone, the size the layout was fitted to: the top strip ends at
// 60px and Full leaves the drawing 30% of the window.
const phone = (over: Partial<SheetMetrics> = {}): SheetMetrics => ({
  viewport: 664,
  stripBottom: 60,
  transport: 0,
  natural: 2000,
  small: 192,
  ...over,
});

describe('sheetHeights', () => {
  it('keeps the drawing 30% of the window at Full', () => {
    expect(sheetHeights(phone()).full).toBe(Math.round(664 - 60 - 0.3 * 664));
  });

  // On this phone Half (332) and Full (405) came out 73px apart, and a drag
  // between them read as the card refusing to go further.
  it('folds Half into Full when the two are too close to tell apart', () => {
    const px = sheetHeights(phone());
    expect(px.half).toBe(px.full);
    expect(stopsOf(px)).toEqual(['small', 'full']);
  });

  it('keeps three stops where the window is tall enough for them', () => {
    const px = sheetHeights(phone({ viewport: 900 }));
    expect(stopsOf(px)).toEqual(['small', 'half', 'full']);
    expect(px.half - px.small).toBeGreaterThanOrEqual(MIN_GAP_PX);
    expect(px.full - px.half).toBeGreaterThanOrEqual(MIN_GAP_PX);
  });

  it('folds Half into Full when Half is hardly more than Small', () => {
    const px = sheetHeights(phone({ viewport: 900, small: 400 }));
    expect(px.half).toBe(px.full);
  });

  // Hiding a sliver behind a drag is worse than showing it.
  it('shows everything at every height when Full is hardly more than Small', () => {
    const px = sheetHeights(phone({ natural: 230 }));
    expect(px).toEqual({ small: 230, half: 230, full: 230 });
    expect(stopsOf(px)).toEqual(['small']);
  });

  // Under a tall multi-mechanism transport, Full is tightly capped while content
  // still overflows: Small must stay at its primary boundary instead of slicing a row.
  it('preserves Small when Full is close to Small but content still overflows Full', () => {
    const px = sheetHeights(phone({ transport: 280, natural: 240, small: 72 }));
    expect(px.small).toBe(72);
    expect(px.full).toBeGreaterThan(px.small);
    expect(stopsOf(px)).toEqual(['small', 'full']);
  });

  it('is never taller than what the card holds', () => {
    const px = sheetHeights(phone({ natural: 320, small: 120 }));
    expect(px.full).toBe(320);
    expect(px.small).toBe(120);
  });

  it('gives up the tutorial band standing on it, at every height', () => {
    const bare = sheetHeights(phone({ viewport: 900 }));
    const banded = sheetHeights(phone({ viewport: 900, band: 120 }));
    expect(banded.full).toBe(bare.full - 120);
    expect(banded.half).toBe(bare.half - 120);
  });

  // At Small the whole band stands on the card; above it, only its one row.
  it('counts the band folded above Small and whole at Small', () => {
    const px = sheetHeights(phone({ band: 180, bandFolded: 60, small: 300 }));
    expect(px.full).toBe(Math.round(664 - 60 - 0.3 * 664 - 60));
    expect(px.small).toBe(Math.round(664 * 0.5 - 180));
  });

  // Step 3 of the tutorial on this phone: Full with the band folded (246 +
  // 59) is shorter than Small with it whole (131 + 201), so it is no stop.
  it('offers no stop that would make the whole sheet shorter than Small', () => {
    const px = sheetHeights(phone({ band: 201, bandFolded: 59, natural: 246, small: 131 }));
    expect(px.full).toBe(px.small);
    expect(stopsOf(px)).toEqual(['small']);
  });

  it('leaves room for the transport under the card', () => {
    const bare = sheetHeights(phone({ viewport: 900 }));
    const withTransport = sheetHeights(phone({ viewport: 900, transport: 80 }));
    expect(withTransport.full).toBe(bare.full - 80);
  });

  // Dedicated Analysis graph mode on a 390x664 phone: Small (tabs), Half (split),
  // and Full (near-full-height expanded graph).
  it('supports three distinct stops when Analysis overrides drawingShare and halfShare', () => {
    const px = sheetHeights(
      phone({ transport: 92, small: 120, drawingShare: 0.02, halfShare: 0.56 })
    );
    expect(stopsOf(px)).toEqual(['small', 'half', 'full']);
    expect(px.half - px.small).toBeGreaterThanOrEqual(MIN_GAP_PX);
    expect(px.full - px.half).toBeGreaterThanOrEqual(MIN_GAP_PX);
  });
});

describe('settleHeight', () => {
  const three = { small: 200, half: 400, full: 600 };

  it('settles a slow release on the nearest stop', () => {
    expect(settleHeight('small', 290, 0, three)).toBe('small');
    expect(settleHeight('small', 310, 0, three)).toBe('half');
    expect(settleHeight('full', 520, 0.1, three)).toBe('full');
  });

  // Projected rather than thresholded: a gentle toss goes one stop, a hard one two.
  it('aims where the release would coast to', () => {
    expect(settleHeight('small', 260, -1, three)).toBe('half');
    expect(settleHeight('small', 260, -4, three)).toBe('full');
    expect(settleHeight('full', 540, 4, three)).toBe('small');
  });

  it('moves a quick short flick at least one stop', () => {
    expect(settleHeight('half', 410, -0.6, three)).toBe('full');
    expect(settleHeight('half', 390, 0.6, three)).toBe('small');
  });

  it('never leaves the stops', () => {
    expect(settleHeight('full', 640, -5, three)).toBe('full');
    expect(settleHeight('small', 150, 5, three)).toBe('small');
  });

  it('treats heights that came out the same as one stop', () => {
    const two = { small: 200, half: 600, full: 600 };
    expect(settleHeight('small', 220, -0.8, two)).toBe('full');
    expect(settleHeight('half', 580, 0.8, two)).toBe('small');
  });
});

describe('tappedHeight', () => {
  it('opens Small to the next stop up', () => {
    expect(tappedHeight('small', { small: 200, half: 400, full: 600 })).toBe('half');
    expect(tappedHeight('small', { small: 200, half: 600, full: 600 })).toBe('full');
  });

  it('takes anything taller back to Small, a folded Half included', () => {
    expect(tappedHeight('half', { small: 200, half: 600, full: 600 })).toBe('small');
    expect(tappedHeight('half', { small: 200, half: 400, full: 600 })).toBe('small');
    expect(tappedHeight('full', { small: 200, half: 400, full: 600 })).toBe('small');
  });

  it('stays put when there is only one stop', () => {
    expect(tappedHeight('small', { small: 230, half: 230, full: 230 })).toBe('small');
  });
});

describe('rubberBand', () => {
  it('gives less and less the further the finger goes', () => {
    expect(rubberBand(0)).toBe(0);
    expect(rubberBand(40)).toBeLessThan(40);
    expect(rubberBand(80) - rubberBand(40)).toBeLessThan(rubberBand(40));
    expect(rubberBand(10000)).toBeLessThan(120);
  });
});

describe('sheetFloat', () => {
  const px = { small: 200, half: 332, full: 405 };

  it('floats fully at Small and not at all from Half up', () => {
    expect(sheetFloat(200, px)).toBe(1);
    expect(sheetFloat(332, px)).toBe(0);
    expect(sheetFloat(405, px)).toBe(0);
  });

  it('opens out in proportion between Small and Half', () => {
    expect(sheetFloat(266, px)).toBeCloseTo(0.5, 2);
  });

  it('counts within a pixel of a stop as at it', () => {
    expect(sheetFloat(331, px)).toBe(0);
    expect(sheetFloat(201, px)).toBe(1);
  });

  it('measures against Full when Half folded into it', () => {
    expect(sheetFloat(300, { small: 200, half: 400, full: 400 })).toBeCloseTo(0.5, 2);
    expect(sheetFloat(300, { small: 200, half: 200, full: 400 })).toBeCloseTo(0.5, 2);
  });

  it('is always the small card when there is nowhere to grow', () => {
    expect(sheetFloat(250, { small: 250, half: 250, full: 250 })).toBe(1);
  });
});

describe('typingHeight', () => {
  // The keyboard and its key row stand under the card, counted as transport.
  it('fills from the keyboard to one gap under the top strip', () => {
    expect(typingHeight(phone({ transport: 304 }))).toBe(664 - 60 - 12 - 304);
  });

  it('is never taller than what the card holds', () => {
    expect(typingHeight(phone({ transport: 304, natural: 150 }))).toBe(150);
  });

  it('leaves room for the tutorial band folded on top', () => {
    expect(typingHeight(phone({ transport: 304, band: 200, bandFolded: 60 }))).toBe(
      664 - 60 - 12 - 304 - 60
    );
  });
});
