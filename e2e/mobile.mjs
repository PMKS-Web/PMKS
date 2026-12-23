/**
 * The phone layout (#396).
 *
 * PMKS used to greet a touch device with a dialog explaining what it could not
 * do, and later answered it with a long press that opened the right-click
 * menu. Now the panels carry what that menu offered, and the mode panel is a
 * sheet modelled on Apple Maps': a floating card at its smallest, running out
 * to the window's edges as it opens, with a grabber on its top edge and a few
 * heights it settles on. This checks that
 * the page is laid out at the size of the phone, that a held finger opens
 * nothing and a tremor moves nothing, that the sheet behaves, and that a bar
 * can be drawn with nothing but taps.
 *
 *   PMKS_BASE_URL=http://localhost:4200 node e2e/mobile.mjs
 */

const playwright = process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright';
const { chromium, devices } = await import(playwright + '/node_modules/playwright/index.mjs');
import { waitForReady } from './app-ready.mjs';
import { startQuiet } from './quiet-start.mjs';

const BASE = process.env.PMKS_BASE_URL ?? process.env.PMKS_URL ?? 'http://localhost:4200';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';

const results = [];
const record = (name, ok, detail) => {
  results.push([name, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'] });
// Everything below is about layout and gesture. The tutorial opening itself on
// a first visit is real and checked on its own, at the end, in a context that
// has never been here.
await startQuiet(context);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

/** A finger held still on one spot, and lifted. */
async function hold(x, y, ms = 700) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }],
  });
  await page.waitForTimeout(ms);
  const openWhileDown = await page.locator('#contextMenu').count();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(350);
  return { openWhileDown, openAfterLift: await page.locator('#contextMenu').count() };
}

/**
 * A finger that travels, which is a pan and never a press.
 *
 * Deliberately slower than the hold threshold: a swipe that finishes inside
 * half a second proves only that it was quick, and what wants proving is that
 * traveling is what stops it becoming a press.
 */
async function swipe(x, y, dx, dy, steps = 12, gap = 70) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }],
  });
  for (let step = 1; step <= steps; step += 1) {
    await page.waitForTimeout(gap);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + (dx * step) / steps, y: y + (dy * step) / steps, id: 1 }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(350);
}

/** What pan/zoom is applying, so a gesture can be shown to have moved the view. */
const canvasTransform = () =>
  page.evaluate(() => document.querySelector('#canvas g')?.getAttribute('transform') ?? '');

/** Nothing is holding a gesture open. */
const gestureIdle = () =>
  page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    return grid.dragState.grid === 0 && grid.dragState.joint === 0 && grid.dragState.link === 0;
  });

const tap = async (x, y) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }],
  });
  await page.waitForTimeout(60);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(300);
};

const open = (query) =>
  page.goto(`${BASE}/${query ? '?' + query : ''}`, { waitUntil: 'domcontentloaded' });
const menuText = () =>
  page
    .locator('#contextMenu')
    .innerText()
    .catch(() => '');
const box = (selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { y: Math.round(rect.y), h: Math.round(rect.height), w: Math.round(rect.width) };
  }, selector);

// --- the page is laid out for the phone ------------------------------------
await open();
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(600);

const viewport = await page.evaluate(() => ({
  inner: window.innerWidth,
  scroll: document.body.scrollWidth,
}));
// Without the viewport meta a phone lays out at 980px and scales the result
// down, which is legible only in the sense that a photograph of an app is.
record('the page is laid out at the width of the phone', viewport.inner <= 440, viewport);
record('and nothing hangs off the side of it', viewport.scroll <= viewport.inner + 1, viewport);
record(
  'no dialog stands between the reader and the app',
  (await page.locator('app-touchscreen-warning').count()) === 0
);

/**
 * A spot on the canvas with no chrome over it.
 *
 * This used to be the literal point (200, 480), which was open grid for as long
 * as the phone's bottom stack was one card tall. Bringing the shared scrub row
 * back made the stack taller, which lifted the sheet's handle onto that exact
 * spot -- and three checks about long-press started failing on a long-press
 * that was landing on a grip. Asked of the page, it survives the next restyle
 * too.
 */
async function freeGrid() {
  return page.evaluate(() => {
    for (let y = 200; y < window.innerHeight - 40; y += 8) {
      const el = document.elementFromPoint(200, y);
      if (el && el.closest('svg#canvas') && !el.closest('[id^="joint_"]')) return { x: 200, y };
    }
    return { x: 200, y: 300 };
  });
}

// --- a held finger opens nothing --------------------------------------------
// The right-click menu is off on touch (#396): the panels carry what it offered
// -- Attach Link on a joint, Attach Force on a link -- and a held finger on a
// phone is far more often a reader resting a thumb than asking for a menu.
const bare = await freeGrid();
const onGrid = await hold(bare.x, bare.y);
record('a held finger on the grid opens no menu', onGrid.openAfterLift === 0, onGrid);
record('and leaves nothing holding a gesture', await gestureIdle());

record('a tap opens nothing', (await hold(bare.x, bare.y, 120)).openAfterLift === 0);

const viewBefore = await canvasTransform();
await swipe(bare.x, bare.y, 120, 0);
record(
  'a swipe opens nothing, because it is a pan',
  (await page.locator('#contextMenu').count()) === 0
);
// The swipe above runs well past the half-second hold, so this is travel
// rejecting the press rather than the gesture merely being over quickly.
record('and it panned the canvas instead', (await canvasTransform()) !== viewBefore, {
  viewBefore,
  now: await canvasTransform(),
});

// --- what the menu offered is in the panel ----------------------------------
await open(payloads['4-Bar']);
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(800);
const joint = await page.evaluate(() => {
  const rect = document.querySelector('[id^="joint_"]').getBoundingClientRect();
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
});
const onJoint = await hold(joint.x, joint.y);
record('a held finger on a joint opens no menu either', onJoint.openAfterLift === 0, onJoint);
await tap(joint.x, joint.y);
await page.waitForTimeout(500);
const jointPanel = await page
  .locator('app-left-tabs .panel')
  .innerText()
  .catch(() => '');
record('a tap on it opens its panel', /Joint/.test(jointPanel), jointPanel.slice(0, 120));
record(
  'which offers what the menu did',
  /Grounded/.test(jointPanel) && /Link/.test(jointPanel),
  jointPanel.slice(0, 200)
);
await page.keyboard.press('Escape').catch(() => undefined);
await page.waitForTimeout(300);

// --- the sheet ---------------------------------------------------------------
// Modelled on Apple Maps' sheet: a floating card at Small, edge to edge once
// opened, with a grabber on its top edge and a few fixed heights it settles on.
await open(payloads['4-Bar']);
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(800);
const innerHeight = await page.evaluate(() => window.innerHeight);
const sheetBox = () =>
  page.evaluate(() => {
    const panel = document.querySelector('app-left-tabs .panel');
    const box = panel.getBoundingClientRect();
    const style = getComputedStyle(panel);
    const bar = document.querySelector('.sheetGrabBar').getBoundingClientRect();
    return {
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      h: Math.round(box.height),
      left: Math.round(box.left),
      right: Math.round(window.innerWidth - box.right),
      radius: style.borderTopLeftRadius,
      bottomRadius: style.borderBottomLeftRadius,
      rule: style.borderTopWidth,
      gap: Math.round(window.innerHeight - box.bottom),
      state: panel.dataset.sheetHeight,
      // How far the grabber's bar sits below the sheet's top edge.
      grabberInset: Math.round(bar.top - box.top),
    };
  });

const small = await sheetBox();
// It used to start shut, a pill with nothing under it; a reader then had to
// find the pill to learn there was a panel at all.
record('the mode panel starts at its smallest height, not shut', small.h > 80, small);
record('with a grabber on its top edge', small.grabberInset >= 0 && small.grabberInset < 20, small);
// The top strip's 12px gap, with the same radius on all four sheet corners.
record('floating at Small, the gap off each edge', small.left === 12 && small.right === 12, small);
record(
  'a card with rounded corners and no rule along the top',
  small.radius === '20px' && small.bottomRadius === small.radius && small.rule === '0px',
  small
);
record('standing the same gap off the bottom of the window in Edit', small.gap === 12, small);

// Tapped with a finger and off center, because the bar it draws is 4px tall
// and what has to be hittable is the box around it.
const grip = await page.evaluate(() => {
  const rect = document.querySelector('.sheetHandle').getBoundingClientRect();
  return { x: Math.round(rect.x + rect.width * 0.2), y: Math.round(rect.y + rect.height * 0.3) };
});
await tap(grip.x, grip.y);
await page.waitForTimeout(700);
const full = await sheetBox();
record('the grabber takes a finger off the center of its bar', full.h > small.h + 80, {
  grip,
  small,
  full,
});
const stripBottom = await page.evaluate(() =>
  Math.round(document.querySelector('.topStrip').getBoundingClientRect().bottom)
);
record(
  'and opened, it leaves the drawing 30% of the window',
  full.top >= stripBottom + Math.floor(0.3 * innerHeight) - 2,
  { full, stripBottom, innerHeight }
);
record(
  'and opened, it runs out to the edges and the bottom with rounded top corners',
  full.left === 0 &&
    full.right === 0 &&
    full.gap === 0 &&
    full.radius === small.radius &&
    full.bottomRadius === '0px',
  full
);
// Play is pinned to the top of the card, so the title row it ends has to stay
// there too: scrolled away, it left Play floating over the facts below.
const pinned = await page.evaluate(async () => {
  const scroller = document.querySelector('.panel.sheet .page2');
  if (!scroller) return null;
  scroller.scrollTop = 200;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const play = document.querySelector('.sheetPlay')?.getBoundingClientRect();
  const head = document.querySelector('.panel.sheet .mechEditTitle, .panel.sheet .helpTitle');
  const row = head?.getBoundingClientRect();
  const result = {
    scrolled: Math.round(scroller.scrollTop),
    play: play && Math.round(play.top + play.height / 2),
    row: row && [Math.round(row.top), Math.round(row.bottom)],
  };
  scroller.scrollTop = 0;
  return result;
});
record(
  'scrolled, the card keeps the title row Play ends',
  pinned !== null &&
    pinned.scrolled > 0 &&
    pinned.row !== undefined &&
    pinned.play >= pinned.row[0] &&
    pinned.play <= pinned.row[1],
  pinned
);
record(
  'the grabber stays on the top edge in both states',
  full.grabberInset === small.grabberInset,
  { small: small.grabberInset, full: full.grabberInset }
);
await tap(grip.x, full.top + (grip.y - small.top));
await page.waitForTimeout(700);
record('a second tap takes it back down', (await sheetBox()).h === small.h);

// A drag from the grabber follows the finger and settles on a height, rather
// than staying wherever it was let go.
{
  const from = await page.evaluate(() => {
    const rect = document.querySelector('.sheetHandle').getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ ...from, id: 1 }],
  });
  for (let step = 1; step <= 10; step += 1) {
    await page.waitForTimeout(30);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x, y: from.y - step * 6, id: 1 }],
    });
  }
  const during = await sheetBox();
  await page.waitForTimeout(250);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(700);
  const settled = await sheetBox();
  record('a drag on the grabber moves the sheet with the finger', during.h > small.h + 40, {
    small,
    during,
  });
  record(
    'and it settles on one of its heights when let go',
    settled.h === small.h || settled.h === full.h,
    { small: small.h, full: full.h, settled: settled.h }
  );
}

const layoutGap = await page.evaluate(() =>
  Math.round(document.querySelector('.topStrip').getBoundingClientRect().left)
);
record(
  'the mode cards stand off the top of the window by the gap they keep from its sides',
  (await page.evaluate(() =>
    Math.round(document.querySelector('.topStrip').getBoundingClientRect().top)
  )) === layoutGap,
  layoutGap
);
// The status strip used to take the top of the window on a phone, pushing the
// mode tabs down by its own height to repeat what they already say.
record(
  'a phone draws no status strip',
  await page.evaluate(() => document.querySelector('#bottomBar') === null)
);
// Nothing hangs past the edges for a finger to drag the interface sideways by.
// Safari on iOS pans the page over any overflow, `overflow: clip` or not, so
// the body is pinned and clips the cards positioned in it -- the closed
// drawer, parked a width off screen, among them.
record(
  'the page has nothing to pan sideways',
  await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const root = document.documentElement;
    return (
      body.position === 'fixed' &&
      body.overscrollBehaviorX === 'none' &&
      root.scrollWidth <= window.innerWidth &&
      document.body.scrollWidth <= window.innerWidth
    );
  })
);

// Where the drawing meets Safari's bars, its lines fade out into white before
// either edge, so it runs out rather than being cut off (#396). The device
// here is an iPhone in Safari.
const edge = await page.evaluate(() => {
  const grid = document.querySelector('app-new-grid');
  return {
    marked: document.documentElement.classList.contains('safariBars'),
    top: getComputedStyle(grid, '::after').backgroundImage,
    bottom: getComputedStyle(grid, '::before').backgroundImage,
    bottomOverCanvas: getComputedStyle(grid, '::before').zIndex,
  };
});
record(
  'in Safari the drawing fades out into white at the top and the bottom',
  edge.marked &&
    edge.top.startsWith('linear-gradient(rgb(255, 255, 255), ') &&
    edge.bottom.endsWith(', rgb(255, 255, 255))') &&
    edge.bottomOverCanvas === '1',
  edge
);

// Safari will not paint under its bars while anything is open in the top
// layer or a fixed box sits on an edge, however hidden: on the hardware, an
// empty message stack and a shut drawer were each enough (docs/short-notes.md).
const atRest = () =>
  page.evaluate(() => ({
    openPopovers: [...document.querySelectorAll(':popover-open')].map((el) => el.className),
    stack: getComputedStyle(document.querySelector('.notificationStack')).display,
    drawer: getComputedStyle(document.getElementById('rightPanel')).display,
  }));
const rest = await atRest();
record(
  'at rest nothing is open in the top layer, and the shut drawer and the empty message stack are out of the layout',
  rest.openPopovers.length === 0 && rest.stack === 'none' && rest.drawer === 'none',
  rest
);
await page.evaluate(() => {
  const stack = ng.getComponent(document.querySelector('app-notification-stack'));
  stack.notifications.news('edge-probe', 'A message, to see the stack come and go.', {
    durationMs: 600,
  });
});
// A poke from outside is not a change Angular hears of: a real input is (e2e notes).
await page.mouse.move(200, 300);
await page.mouse.move(204, 304);
await page.waitForTimeout(300);
const showing = await atRest();
await page.waitForTimeout(1500);
await page.mouse.move(200, 300);
await page.waitForTimeout(300);
const gone = await atRest();
record(
  'a message opens the stack, and the stack shuts again once the message has gone',
  showing.stack !== 'none' &&
    showing.openPopovers.length === 1 &&
    gone.stack === 'none' &&
    gone.openPopovers.length === 0,
  { showing, gone }
);

// Chrome on an iPhone keeps its bars beside the page rather than over it, so
// the drawing simply runs to the page's edge there, with no fade.
{
  const chromeOnIphone = await browser.newContext({
    ...devices['iPhone 13'],
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 ' +
      '(KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  });
  const other = await chromeOnIphone.newPage();
  await other.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
  await other.waitForTimeout(2500);
  const plain = await other.evaluate(() => {
    const grid = document.querySelector('app-new-grid');
    return {
      marked: document.documentElement.classList.contains('safariBars'),
      top: getComputedStyle(grid, '::after').content,
      bottom: getComputedStyle(grid, '::before').content,
    };
  });
  record(
    'in Chrome on an iPhone the drawing runs to the edge, with no fade',
    !plain.marked && plain.top === 'none' && plain.bottom === 'none',
    plain
  );
  await chromeOnIphone.close();
}

// The transport docks to the bottom in the analyses, so the sheet has to stand
// on it rather than over it.
await page.locator('.tabButton').nth(2).click({ force: true });
await page.waitForTimeout(1200);
const sheet = await sheetBox();
const cluster = await box('.playbackRow');
const railStyle = await page.evaluate(() => {
  const card = getComputedStyle(document.querySelector('.phoneCard'));
  const play = getComputedStyle(document.querySelector('.phoneCard .playButton'));
  return {
    padding: [card.paddingTop, card.paddingRight, card.paddingBottom, card.paddingLeft],
    radius: card.borderBottomRightRadius,
    innerRadius: getComputedStyle(document.querySelector('.phoneCard .mechRow'))
      .borderBottomRightRadius,
    hit: parseFloat(play.width),
    fill: parseFloat(play.width) - 2 * parseFloat(play.borderLeftWidth),
    clip: play.backgroundClip,
  };
});
record(
  'the transport has equal insets and a smaller Play fill inside its touch target',
  railStyle.padding.every((value) => value === railStyle.padding[0]) &&
    railStyle.radius === sheet.radius &&
    parseFloat(railStyle.innerRadius) + parseFloat(railStyle.padding[0]) ===
      parseFloat(railStyle.radius) &&
    railStyle.hit >= 44 &&
    railStyle.fill <= 36 &&
    railStyle.clip === 'padding-box',
  railStyle
);
record('the sheet stands on the controls, not over them', sheet.bottom <= cluster.y + 2, {
  cluster,
  sheet,
});
record(
  'and the controls float the same gap off the bottom of the window',
  cluster.y + cluster.h === innerHeight - 12,
  {
    cluster,
    innerHeight,
  }
);
// Two lines: the transport and the scrub row. Parking precisely mid-cycle is
// what editing at a pose is built on, and a phone without it is a phone
// without the feature.
record('the controls are two rows, no more', cluster.h <= 140, { cluster });
record(
  'with the shared scrubber in them',
  (await page.locator('.scrubCard:visible').count()) === 1
);
record(
  'and one row on it, whatever the drawing holds',
  (await page.locator('.mechRow').count()) === 1,
  await page.locator('.mechRow').count()
);
record('and no control that would produce more', (await page.locator('.syncToggle').count()) === 0);

// A phone can arrive at an unsynced drawing without ever having been offered
// the control that unsyncs one -- from a URL, or from a desktop window being
// narrowed. Filtering the per-machine rows down to the one marked `master`
// looked right and was not: it handed back the *first machine's* private row,
// labeled M1 and moving only M1, with nothing on screen saying the others
// existed.
{
  /** Two four-bars side by side, each with its own drive. */
  const twoFourBars =
    '?2P.Ay,1E8.K,0.1011.6A,A,0mv,0VU,0.0B,B,0e_,E6,0.0C,C,l1,WW,0.4D,D,qD,0Pk,0.6E,E,2Y_,0,0.' +
    '0F,F,2Y_,GJ,0.0G,G,3Jt,Wc,0.4H,H,3aA,0,0..YRAB,AB,Fe,Fe,0ix,08i,c5cae9,A,B,,.' +
    'YRBC,BC,Fe,Fe,32,NJ,303e9f,B,C,,.YRCD,CD,Fe,Fe,nd,3P,0d125a,C,D,,.' +
    'AREF,EF,0,0,2Y_,8A,555555,E,F,,.ARFG,FG,0,0,2xQ,OS,555555,F,G,,.' +
    'ARGH,GH,0,0,3S0,GJ,555555,G,H,,...N_L';
  await page.goto(BASE + '/' + twoFourBars, { waitUntil: 'domcontentloaded' });
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const srv = window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    srv.setSyncMechanisms(false);
  });
  // The transport, and the clock control with it, belongs to the analyses;
  // in Edit a phone puts Play in the panel's title row instead.
  await page.locator('.tabButton').nth(2).click({ force: true });
  await page.waitForTimeout(1200);
  const unsynced = await page.evaluate(() => {
    const bar = window.ng.getComponent(document.querySelector('app-playback-bar'));
    return {
      shown: bar.shownRows.map((row) => ({ id: row.id, index: row.index })),
      machines: bar.mechanism.mechanisms.filter((one) => one.isMechanismValid()).length,
    };
  });
  // The phone used to be shown as synced by construction, so an unsynced
  // drawing collapsed to one row there and a reader who had set the machines
  // running independently on a desktop could not control either of them. It
  // keeps the rows now, and offers the way back to one clock inside the card.
  record(
    'an unsynced drawing keeps a row per machine on a phone',
    unsynced.shown.length === unsynced.machines && unsynced.shown.every((row) => row.index >= 0),
    unsynced
  );
  record(
    'and the way back to one shared clock is offered there',
    (await page.locator('.phoneSync').count()) === 1,
    await page
      .locator('.phoneSync')
      .innerText()
      .catch(() => null)
  );
}

// Back to one row. The controls are fixed to the bottom and the sheet opens
// over the canvas above them: a control that changes place when a panel opens
// is a control the reader has to find twice. They float with the Small card,
// so opening settles them the float's 12px onto the window's edge, no more.
await open(payloads['4-Bar']);
await waitForReady(page).catch(() => undefined);
await page.locator('.tabButton').nth(2).click({ force: true });
await page.waitForTimeout(1200);
const rowWhileSmall = (await box('.playbackRow')).y;
await page.locator('.sheetHandle').click();
await page.waitForTimeout(700);
const rowWhileOpen = (await box('.playbackRow')).y;
record(
  'and they stay put when the sheet opens, but for the float',
  rowWhileOpen - rowWhileSmall === 12,
  {
    rowWhileSmall,
    rowWhileOpen,
  }
);
await page.locator('.sheetHandle').click();
await page.waitForTimeout(700);

// --- and a bar can be drawn with nothing but taps ---------------------------
await open();
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(700);
const before = await page.evaluate(
  () => window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.joints.length
);
const emptyHeight = (await sheetBox()).h;
await page.locator('app-left-tabs .panel').getByRole('button', { name: 'Add Link' }).first().tap();
// A stale measurement briefly grew the armed sheet, then shrank it back.
// Measure through the transition since the settled height missed the jump.
const armedHeight = await page.evaluate(async () => {
  const panel = document.querySelector('app-left-tabs .panel');
  const start = performance.now();
  let peak = 0;
  do {
    await new Promise(requestAnimationFrame);
    peak = Math.max(peak, panel.getBoundingClientRect().height);
  } while (performance.now() - start < 500);
  return peak;
});
record('arming Link leaves the drawing area steady', armedHeight <= emptyHeight + 2, {
  emptyHeight,
  armedHeight,
});
// Both ends are set by a press each, above the sheet.
await tap(130, 200);
await tap(260, 300);
await page.waitForTimeout(800);
const after = await page.evaluate(
  () => window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.joints.length
);
record('a link can be drawn with the panel’s Link and two taps', after - before === 2, {
  before,
  after,
});
record('and the canvas is not left holding the gesture', await gestureIdle());

// A new tip is ready to extend. A landing near the sheet must not
// drop behind it or leave the next tap aimed at an unrelated control.
const tipPanel = page.locator('app-left-tabs .panel');
const attach = tipPanel.getByRole('button', { name: 'Attach Link', exact: true });
const atB = await sheetBox();
const titleCenters = await tipPanel.evaluate((panel) =>
  ['.compactHead', '.sheetPlay'].map((selector) => {
    const r = panel.querySelector(selector).getBoundingClientRect();
    return r.y + r.height / 2;
  })
);
record(
  'Play lines up with the selected joint title',
  Math.abs(titleCenters[0] - titleCenters[1]) < 2,
  titleCenters
);
record(
  'drawing AB leaves B ready to extend',
  /Joint B/.test(await tipPanel.innerText()) && (await attach.isVisible())
);
const jointCorners = await tipPanel.evaluate((panel) => {
  const card = panel.getBoundingClientRect();
  const states = [...panel.querySelectorAll('.statePrimaryGroup .stateItem')];
  const buttons = [...panel.querySelectorAll('.jointAttach .compactAttachStrip #button-block')];
  return buttons.map((button, i) => {
    const corner = i === 0 ? 'borderBottomLeftRadius' : 'borderBottomRightRadius';
    const row = states[i].getBoundingClientRect();
    const r = button.getBoundingClientRect();
    return {
      inset:
        parseFloat(getComputedStyle(panel)[corner]) - parseFloat(getComputedStyle(button)[corner]),
      side: i === 0 ? r.left - card.left : card.right - r.right,
      bottom: card.bottom - r.bottom,
      aligned: Math.abs(row.left - r.left) < 1 && Math.abs(row.width - r.width) < 1,
      height: r.height,
    };
  });
});
record(
  'each switch aligns with its action and both bottom corners are concentric',
  jointCorners.length === 2 &&
    jointCorners.every(
      ({ inset, side, bottom, aligned, height }) =>
        inset === 12 &&
        Math.abs(side - inset) < 1 &&
        Math.abs(bottom - inset) < 1 &&
        aligned &&
        height >= 44
    ),
  jointCorners
);
await attach.tap();
await page.waitForTimeout(450);
const armedAtB = await sheetBox();
await tap(280, armedAtB.top - 16);
await page.waitForTimeout(750);
const atC = await sheetBox();
const tip = await page.locator('#joint_C').boundingBox();
record(
  'attaching BC keeps the panel steady and the new tip clear of the sheet',
  /Joint C/.test(await tipPanel.innerText()) &&
    Math.abs(atB.top - armedAtB.top) < 2 &&
    Math.abs(atC.top - atB.top) < 2 &&
    tip &&
    tip.y + tip.height < atC.top &&
    (await gestureIdle()),
  { atB, armedAtB, atC, tip }
);

// --- touch drag-to-create end-to-end (#396 core flow) -----------------------
// Arm Link, drag finger from start to end to place a bar, chain a second bar
// with Attach Link + drag, verify Undo removes it cleanly, and confirm
// canceling an armed tool leaves no stray link.
await open();
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(600);
await page.locator('app-left-tabs .panel').getByRole('button', { name: 'Add Link' }).first().tap();
await page.waitForTimeout(250);
const dragStart = { x: 110, y: 220 };
const dragEnd = { x: 250, y: 270 };
const dragCdp = await context.newCDPSession(page);
await dragCdp.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [{ x: dragStart.x, y: dragStart.y, id: 11 }],
});
for (let step = 1; step <= 6; step++) {
  await dragCdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      {
        x: Math.round(dragStart.x + ((dragEnd.x - dragStart.x) * step) / 6),
        y: Math.round(dragStart.y + ((dragEnd.y - dragStart.y) * step) / 6),
        id: 11,
      },
    ],
  });
  await page.waitForTimeout(25);
}
await dragCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await page.waitForTimeout(500);
const afterDragLink = await page.evaluate(() => {
  const srv = window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  return { joints: srv.joints.length, links: srv.links.length };
});
record(
  'touch drag-to-create draws a link in one stroke and leaves B selected',
  afterDragLink.joints === 2 &&
    afterDragLink.links === 1 &&
    /Joint B/.test(await tipPanel.innerText()) &&
    (await gestureIdle()),
  afterDragLink
);
// Chain a second link from Joint B by dragging Attach Link.
await tipPanel.getByRole('button', { name: 'Attach Link', exact: true }).tap();
await page.waitForTimeout(250);
const attachEnd = { x: 310, y: 190 };
await dragCdp.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [{ x: dragEnd.x, y: dragEnd.y, id: 12 }],
});
for (let step = 1; step <= 5; step++) {
  await dragCdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      {
        x: Math.round(dragEnd.x + ((attachEnd.x - dragEnd.x) * step) / 5),
        y: Math.round(dragEnd.y + ((attachEnd.y - dragEnd.y) * step) / 5),
        id: 12,
      },
    ],
  });
  await page.waitForTimeout(25);
}
await dragCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await dragCdp.detach();
await page.waitForTimeout(500);
const afterDragChain = await page.evaluate(() => {
  const srv = window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  return { joints: srv.joints.length, links: srv.links.length };
});
record(
  'touch drag-to-attach chains a second link from the selected joint',
  afterDragChain.joints === 3 && afterDragChain.links === 2 && (await gestureIdle()),
  afterDragChain
);
// Cancel an armed tool without committing anything, then verify Attach Link pressed
// on bare grid (away from the joint) aims the free end as the finger drags without
// panning the grid and places on release, and Undo removes both chained links.
await tipPanel.getByRole('button', { name: 'Attach Link', exact: true }).tap();
await page.waitForTimeout(200);
await page.getByRole('button', { name: 'Cancel' }).tap();
await page.waitForTimeout(250);
await tipPanel.getByRole('button', { name: 'Attach Link', exact: true }).tap();
await page.waitForTimeout(250);
const offJointStart = { x: 240, y: 170 };
const offJointEnd = { x: 140, y: 130 };
const panBeforeOffJoint = await page.evaluate(() => {
  const g = window.ng.getComponent(document.querySelector('app-new-grid'));
  return { pan: g.svgGrid.getPan(), links: g.mechanismSrv.links.length };
});
const offCdp = await context.newCDPSession(page);
await offCdp.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [{ x: offJointStart.x, y: offJointStart.y, id: 13 }],
});
await page.waitForTimeout(50);
const midTouchdown = await page.evaluate(() => {
  const g = window.ng.getComponent(document.querySelector('app-new-grid'));
  return {
    links: g.mechanismSrv.links.length,
    preview: !!g.linkPreview,
    stroke: g.dragState.stroke.live,
  };
});
for (let step = 1; step <= 6; step++) {
  await offCdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      {
        x: Math.round(offJointStart.x + ((offJointEnd.x - offJointStart.x) * step) / 6),
        y: Math.round(offJointStart.y + ((offJointEnd.y - offJointStart.y) * step) / 6),
        id: 13,
      },
    ],
  });
  await page.waitForTimeout(25);
}
const midOffDrag = await page.evaluate(() => {
  const g = window.ng.getComponent(document.querySelector('app-new-grid'));
  const to = g.linkPreview ? g.svgGrid.modelToScreen(g.linkPreview.to) : null;
  return {
    links: g.mechanismSrv.links.length,
    pan: g.svgGrid.getPan(),
    previewTo: to ? { x: to.x, y: to.y } : null,
  };
});
await offCdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await offCdp.detach();
await page.waitForTimeout(450);
const afterOffJoint = await page.evaluate(() => {
  const g = window.ng.getComponent(document.querySelector('app-new-grid'));
  const tip = g.mechanismSrv.joints[g.mechanismSrv.joints.length - 1];
  const tipScreen = tip ? g.svgGrid.modelToScreen(tip) : null;
  return {
    links: g.mechanismSrv.links.length,
    pan: g.svgGrid.getPan(),
    tipScreen: tipScreen ? { x: tipScreen.x, y: tipScreen.y } : null,
  };
});
record(
  'touch Attach Link pressed away from the joint follows the finger without panning and places on release',
  midTouchdown.links === panBeforeOffJoint.links &&
    midTouchdown.stroke &&
    midTouchdown.preview &&
    midOffDrag.links === panBeforeOffJoint.links &&
    midOffDrag.previewTo &&
    Math.hypot(midOffDrag.previewTo.x - offJointEnd.x, midOffDrag.previewTo.y - offJointEnd.y) <
      25 &&
    Math.hypot(
      midOffDrag.pan.x - panBeforeOffJoint.pan.x,
      midOffDrag.pan.y - panBeforeOffJoint.pan.y
    ) < 2 &&
    afterOffJoint.links === panBeforeOffJoint.links + 1 &&
    Math.hypot(
      afterOffJoint.pan.x - panBeforeOffJoint.pan.x,
      afterOffJoint.pan.y - panBeforeOffJoint.pan.y
    ) < 2 &&
    afterOffJoint.tipScreen &&
    Math.hypot(
      afterOffJoint.tipScreen.x - offJointEnd.x,
      afterOffJoint.tipScreen.y - offJointEnd.y
    ) < 25 &&
    (await gestureIdle()),
  { panBeforeOffJoint, midTouchdown, midOffDrag, afterOffJoint }
);
await page.locator('button[aria-label="Undo"]').tap();
await page.waitForTimeout(350);
await page.locator('button[aria-label="Undo"]').tap();
await page.waitForTimeout(400);
const afterUndoDrag = await page.evaluate(() => {
  const srv = window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  return { joints: srv.joints.length, links: srv.links.length };
});
record(
  'canceling an armed drag tool leaves no part, and Undo removes the dragged link',
  afterUndoDrag.joints === 2 && afterUndoDrag.links === 1 && (await gestureIdle()),
  afterUndoDrag
);
// Expanding the Edit sheet exposes the touch panel routes (Background Image, Lock All / Unlock All).
await tap(60, 120);
await page.waitForTimeout(300);
await page.locator('.sheetHandle').click();
await page.waitForTimeout(450);
const touchRoutes = await tipPanel.evaluate((panel) => ({
  bg: !!panel.querySelector('button[aria-label="Background Image"]'),
  lockAll: !!panel.querySelector('button[aria-label="Lock All"]'),
  unlockAll: !!panel.querySelector('button[aria-label="Unlock All"]'),
  scrollFadesVisible: [...panel.querySelectorAll('.scrollFadeBottom')].filter(
    (el) => getComputedStyle(el).display !== 'none'
  ).length,
}));
record(
  'expanded Edit sheet exposes Background Image and Lock/Unlock All on touch without bottom scroll fade',
  touchRoutes.bg &&
    touchRoutes.lockAll &&
    touchRoutes.unlockAll &&
    touchRoutes.scrollFadesVisible === 0,
  touchRoutes
);
await page.locator('.sheetHandle').click();
await page.waitForTimeout(450);

// --- the gestures the press has to share the canvas with --------------------
await open(payloads['4-Bar']);
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(800);

const jointModel = (id) =>
  page.evaluate((which) => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const joint = grid.mechanismSrv.joints.find((candidate) => candidate.id === which);
    return { x: joint.x, y: joint.y };
  }, id);
const jointScreen = (id) =>
  page.evaluate((which) => {
    const rect = document.getElementById('joint_' + which).getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  }, id);

/** A finger that takes hold of something and moves it. */
async function dragFinger(from, dx, dy) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: from.x, y: from.y, id: 1 }],
  });
  for (let step = 1; step <= 8; step += 1) {
    await page.waitForTimeout(40);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x + (dx * step) / 8, y: from.y + (dy * step) / 8, id: 1 }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(700);
}

const beforeDrag = await jointModel('B');
await dragFinger(await jointScreen('B'), 48, -32);
const afterDrag = await jointModel('B');
record(
  'a finger still drags a joint',
  Math.hypot(afterDrag.x - beforeDrag.x, afterDrag.y - beforeDrag.y) > 0.05,
  { beforeDrag, afterDrag }
);
record('and the drag opened no menu', (await page.locator('#contextMenu').count()) === 0);

// The suppressor that keeps the lift from closing the menu is armed for exactly
// one lift. Left armed it would make the canvas untappable ever after.
await hold(120, 250);
await page.keyboard.press('Escape').catch(() => undefined);
await page.waitForTimeout(400);
const beforeSecond = await jointModel('B');
await dragFinger(await jointScreen('B'), -48, 32);
const afterSecond = await jointModel('B');
record(
  'and the canvas still answers a finger after a long press',
  Math.hypot(afterSecond.x - beforeSecond.x, afterSecond.y - beforeSecond.y) > 0.05,
  { beforeSecond, afterSecond }
);

// Force endpoints carry fingertip-sized hit targets on touch so dragging either
// the direction tip or the anchor works even when the finger lands off-center.
{
  await page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const link = grid.mechanismSrv.links.find((l) => l.name === 'BC') ?? grid.mechanismSrv.links[1];
    const [j1, j2] = link.joints;
    const mid = { x: (j1.x + j2.x) / 2, y: (j1.y + j2.y) / 2 };
    const len = Math.hypot(j2.x - j1.x, j2.y - j1.y) * 0.7;
    grid.mechanismSrv.createForce(mid, { x: mid.x, y: mid.y + len }, link);
    const force = grid.mechanismSrv.forces[grid.mechanismSrv.forces.length - 1];
    grid.activeObjService.updateSelectedObj(force);
    window.ng.applyChanges(grid);
  });
  await page.waitForTimeout(350);
  const endpoints = await page.evaluate(() => {
    const box = (sel) => {
      const b = document.querySelector(sel)?.getBoundingClientRect();
      return b
        ? {
            cx: Math.round(b.left + b.width / 2),
            cy: Math.round(b.top + b.height / 2),
            w: Math.round(b.width),
            h: Math.round(b.height),
          }
        : null;
    };
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const f = grid.mechanismSrv.forces[grid.mechanismSrv.forces.length - 1];
    return {
      startCircle: box('#startForceEndpoint circle'),
      endCircle: box('#endForceEndpoint circle'),
      endRect: box('#endForceEndpoint rect'),
      angle: f.angleRad,
      start: { x: f.startCoord.x, y: f.startCoord.y },
    };
  });
  record(
    'force endpoints offer fingertip-sized touch targets and a readable handle',
    endpoints.startCircle &&
      endpoints.endCircle &&
      endpoints.endRect &&
      endpoints.startCircle.w >= 44 &&
      endpoints.endCircle.w >= 44 &&
      endpoints.endRect.w >= 10,
    endpoints
  );
  // Grab 16px above the force tip (outside the old 20px circle) and drag sideways.
  await dragFinger({ x: endpoints.endCircle.cx, y: endpoints.endCircle.cy - 16 }, 52, 24);
  const afterTipDrag = await page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const f = grid.mechanismSrv.forces[grid.mechanismSrv.forces.length - 1];
    return { angle: f.angleRad, start: { x: f.startCoord.x, y: f.startCoord.y } };
  });
  record(
    'an off-center finger on the force tip rotates the force instead of panning',
    Math.abs(afterTipDrag.angle - endpoints.angle) > 0.15,
    { before: endpoints.angle, after: afterTipDrag.angle }
  );
  // Grab 14px below the force base and slide along link BC.
  await dragFinger({ x: endpoints.startCircle.cx, y: endpoints.startCircle.cy + 14 }, 36, -12);
  const afterBaseDrag = await page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const f = grid.mechanismSrv.forces[grid.mechanismSrv.forces.length - 1];
    const after = { x: f.startCoord.x, y: f.startCoord.y };
    grid.mechanismSrv.deleteForce(f);
    grid.activeObjService.updateSelectedObj(undefined);
    window.ng.applyChanges(grid);
    return after;
  });
  record(
    'an off-center finger on the force base slides its anchor along the link',
    Math.hypot(afterBaseDrag.x - afterTipDrag.start.x, afterBaseDrag.y - afterTipDrag.start.y) >
      0.05,
    { before: afterTipDrag.start, after: afterBaseDrag }
  );
  await page.waitForTimeout(300);
}

// A pinch is two fingers holding still for as long as it takes to zoom.
const pinch = await context.newCDPSession(page);
await pinch.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [{ x: 150, y: 250, id: 1 }],
});
await page.waitForTimeout(120);
await pinch.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [
    { x: 150, y: 250, id: 1 },
    { x: 280, y: 400, id: 2 },
  ],
});
await page.waitForTimeout(800);
const duringPinch = await page.locator('#contextMenu').count();
await pinch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await pinch.detach();
await page.waitForTimeout(400);
record('two fingers open no menu', duringPinch === 0, { duringPinch });

record(
  'and nothing is left holding a gesture',
  await page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    return grid.dragState.grid === 0 && grid.dragState.joint === 0 && grid.dragState.link === 0;
  })
);

// --- synthesis places by tapping, and a hold opens nothing ------------------
// The one place in the app where a plain tap on the canvas *makes* something,
// so it is the one place a press and a tap could be confused for each other.
await open();
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(700);
await page.locator('.tabButton').first().click({ force: true });
await page.waitForTimeout(900);
await page.locator('#synthesisPanel .kindCard--on').click({ force: true });
await page.waitForTimeout(700);
// Placing is an armed tool: the sheet drops to its smallest height and says
// what the next press does, so the canvas above it is free to tap.
await page
  .locator('#synthesisPanel')
  .getByRole('button', { name: /Add Position 1|Place Position/ })
  .first()
  .click({ force: true });
await page.waitForTimeout(600);

const poseCount = () =>
  page.evaluate(
    () =>
      Object.keys(
        window.ng.getComponent(document.querySelector('app-synthesis-panel')).design.poses
      ).length
  );
await tap(200, 200);
await page.waitForTimeout(600);
record('a tap drops a synthesis position', (await poseCount()) === 1);

const inSynthesis = await hold(120, 140);
record('and a hold there opens no menu', inSynthesis.openAfterLift === 0, inSynthesis);
await page.keyboard.press('Escape').catch(() => undefined);
await page.waitForTimeout(300);

// --- the ways a press used to move the mechanism behind the reader's back ---
await open(payloads['4-Bar']);
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(800);

const jointB = () =>
  page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const joint = grid.mechanismSrv.joints.find((candidate) => candidate.id === 'B');
    return { x: joint.x, y: joint.y };
  });
const jointBOnScreen = () =>
  page.evaluate(() => {
    const rect = document.getElementById('joint_B').getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  });
const moved = (a, c) => Math.hypot(c.x - a.x, c.y - a.y);

// A finger is never perfectly still. The drag used to be held off for 100ms
// or ten pixels, which is a mouse's rule, and with the long press off nothing
// else held a finger: every tremor moved the joint the reader meant to tap.
// For a finger only distance decides.
{
  const target = await jointBOnScreen();
  const before = await jointB();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: target.x, y: target.y, id: 1 }],
  });
  await page.waitForTimeout(160);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: target.x + 8, y: target.y, id: 1 }],
  });
  await page.waitForTimeout(600);
  const openedMenu = await page.locator('#contextMenu').count();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(500);
  const after = await jointB();
  record('a press that wobbles opens nothing', openedMenu === 0);
  record('and moves nothing', moved(before, after) < 0.001, { before, after });
}

// A finger laid on a moving part stops it, at the frame it was showing --
// exactly as a mouse press does. This is the whole of Gate 3's touch half: one
// rule on both pointers, and the gesture that follows classifies as a tap, a
// drag or a long press against a machine that is now standing still.
{
  // Slowed right down first, because aiming at where a joint *was* is a press
  // on empty canvas -- a fact about moving targets, not about the app.
  await page.evaluate(() => {
    const srv = window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    const driven = srv.joints.find((joint) => joint.input);
    driven.driveSpeed = 0.5;
    srv.updateMechanism();
    srv.setAllPlaying(true);
  });
  await page.waitForTimeout(900);
  const running = await page.evaluate(
    () => window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.isPlaying
  );
  record('the mechanism is running before the grab', running);

  const target = await jointBOnScreen();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: target.x, y: target.y, id: 1 }],
  });
  await page.waitForTimeout(200);
  const held = await page.evaluate(
    () => window.ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.isPlaying
  );
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(300);
  record('a finger on a moving joint stops it', held === false, { held });
  record('and no drag has begun', await gestureIdle());
}

// A pinch that happens to start on a joint is about the view, not the joint.
//
// Both fingers have to be on the canvas for this to ask anything. It used to
// put the second 120px below and right of B, and once the phone layout gave the
// sheet more room that point was on the sheet: the canvas saw one finger, which
// is a drag, and before that both fingers were on the panel and the check
// passed without touching the drawing at all. So the second finger goes above
// and right, and the check first says where both landed.
{
  const target = await jointBOnScreen();
  const second = { x: target.x + 120, y: target.y - 120 };
  const onCanvas = (point) =>
    page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && !!hit.closest('app-new-grid') && !hit.closest('app-left-tabs');
    }, point);
  record(
    'both fingers of the pinch land on the drawing',
    (await onCanvas(target)) && (await onCanvas(second)),
    {
      target,
      second,
    }
  );
  const before = await jointB();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: target.x, y: target.y, id: 1 }],
  });
  await page.waitForTimeout(100);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: target.x, y: target.y, id: 1 },
      { x: second.x, y: second.y, id: 2 },
    ],
  });
  for (let step = 1; step <= 6; step += 1) {
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: target.x - step * 8, y: target.y + step * 8, id: 1 },
        { x: second.x + step * 8, y: second.y - step * 8, id: 2 },
      ],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(600);
  record('a pinch begun on a joint leaves the joint alone', moved(before, await jointB()) < 0.001, {
    before,
    after: await jointB(),
  });
}

// A plain tap must not leave the canvas believing the joint is still held. The
// browser's compatibility mousedown after a touch used to be read as a press
// with no pointerdown, and answered with a synthetic one nothing ever released.
{
  const target = await jointBOnScreen();
  await tap(target.x, target.y);
  await page.waitForTimeout(500);
  record('a tap on a joint lets go of it', await gestureIdle());
}

// Opening the sheet takes half the window; the drawing has to come out from
// under it rather than sit behind it.
//
// From a fresh load, and that matters. Once a reader has panned or pinched, the
// canvas remembers the view they chose and holds it against chrome moving --
// which is right, and is why this cannot be asserted after the gestures above.
{
  await open(payloads['4-Bar']);
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(900);
  await page.locator('.sheetHandle').click();
  const lowestJoint = () =>
    page.evaluate(() =>
      Math.round(
        Math.max(
          ...[...document.querySelectorAll('[id^="joint_"]')].map(
            (el) => el.getBoundingClientRect().bottom
          )
        )
      )
    );
  // Polled until the drawing stops moving rather than waited out on the clock.
  // The re-frame eases, and how long it takes depends on how far the drawing
  // has to travel -- which grew when the phone's bottom stack did. A flat
  // second used to be enough and then was not, by two pixels.
  let lowest = await lowestJoint();
  let still = 0;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(100);
    const next = await lowestJoint();
    // Four readings the same, not one: the sheet's own slide runs before the
    // re-frame does, so a single match taken early is the drawing holding
    // still in the moment *before* it starts moving.
    still = next === lowest ? still + 1 : 0;
    lowest = next;
    // Not before the slide has even begun: the sheet takes a moment to publish
    // its height, and the drawing holds perfectly still until it does. Twelve
    // ticks is past that and still well inside the ease.
    if (i > 12 && still >= 4) break;
  }
  const sheetTop = (await box('.panel')).y;
  record('opening the sheet reframes the drawing above it', lowest <= sheetTop, {
    lowest,
    sheetTop,
  });
  await page.locator('.sheetHandle').click();
  await page.waitForTimeout(700);
}

// --- the cases a second review found the first fixes still let through ------
await open(payloads['4-Bar']);
await waitForReady(page).catch(() => undefined);
await page.waitForTimeout(800);

const modelOf = (id) =>
  page.evaluate((which) => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const joint = grid.mechanismSrv.joints.find((candidate) => candidate.id === which);
    return { x: joint.x, y: joint.y };
  }, id);
const screenOf = (id) =>
  page.evaluate((which) => {
    const rect = document.getElementById('joint_' + which).getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  }, id);

// Canceling the first finger's grip is not enough: the second finger has a
// pointerdown of its own, and landing on a part takes hold of *that* one.
{
  const first = await screenOf('B');
  const second = await screenOf('C');
  const beforeB = await modelOf('B');
  const beforeC = await modelOf('C');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: first.x, y: first.y, id: 1 }],
  });
  await page.waitForTimeout(100);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: first.x, y: first.y, id: 1 },
      { x: second.x, y: second.y, id: 2 },
    ],
  });
  for (let step = 1; step <= 6; step += 1) {
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: first.x - step * 10, y: first.y - step * 10, id: 1 },
        { x: second.x + step * 10, y: second.y + step * 10, id: 2 },
      ],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(700);
  const movedB = Math.hypot((await modelOf('B')).x - beforeB.x, (await modelOf('B')).y - beforeB.y);
  const movedC = Math.hypot((await modelOf('C')).x - beforeC.x, (await modelOf('C')).y - beforeC.y);
  record(
    'a pinch whose second finger lands on a part moves neither',
    movedB < 0.001 && movedC < 0.001,
    {
      movedB,
      movedC,
    }
  );
}

// A finger held on the canvas while a second lands and lifts first: it used
// to be a menu that had to survive the other finger's lift. With no menu it
// must simply leave nothing behind.
{
  await open();
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(700);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 150, y: 250, id: 1 }],
  });
  await page.waitForTimeout(650);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: 150, y: 250, id: 1 },
      { x: 300, y: 200, id: 2 },
    ],
  });
  await page.waitForTimeout(120);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [{ x: 150, y: 250, id: 1 }],
  });
  await page.waitForTimeout(250);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(500);
  record(
    'a held finger and a second one leave no menu',
    (await page.locator('#contextMenu').count()) === 0
  );
  record('and nothing holding a gesture', await gestureIdle());
}

// A position is dragged by a gesture of its own, outside DragStateService, so
// it had to be told about the undecided press separately: a wobble on it must
// not move it.
{
  await open();
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(700);
  await page.locator('.tabButton').first().click({ force: true });
  await page.waitForTimeout(900);
  await page.locator('#synthesisPanel .kindCard--on').click({ force: true });
  await page.waitForTimeout(700);
  await page.evaluate(() =>
    window.ng.getComponent(document.querySelector('app-synthesis-panel')).design.applyDecoded({
      length: 1000,
      reference: 'CENTER',
      endsOnly: true,
      allowDefect: false,
      constrain: false,
      stage: 'working',
      poses: [
        { at: { x: 0, y: 0 }, thetaDegrees: 0 },
        { at: { x: 800, y: 400 }, thetaDegrees: 25 },
        { at: { x: 1400, y: 1400 }, thetaDegrees: 50 },
      ],
    })
  );
  await page.waitForTimeout(900);
  const posePos = () =>
    page.evaluate(() => {
      const design = window.ng.getComponent(document.querySelector('app-synthesis-panel')).design;
      const first = Object.keys(design.poses)[0];
      return { x: design.poses[first].position.x, y: design.poses[first].position.y };
    });
  const on = await page.evaluate(() => {
    const rect = document.querySelector('.synthPose').getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  });
  const before = await posePos();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: on.x, y: on.y, id: 1 }],
  });
  await page.waitForTimeout(160);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: on.x + 8, y: on.y, id: 1 }],
  });
  await page.waitForTimeout(600);
  const opened = await page.locator('#contextMenu').count();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(600);
  // Held, the position is grabbed and waits for the finger to travel; lifted,
  // nothing may still believe it is held.
  const stillDragging = await page.evaluate(
    () => window.ng.getComponent(document.querySelector('app-new-grid')).synthCanvas.dragging
  );
  const after = await posePos();
  record('a press on a synthesis position opens no menu', opened === 0);
  record(
    'without dragging the position under it',
    Math.hypot(after.x - before.x, after.y - before.y) < 0.001,
    {
      before,
      after,
    }
  );
  record('and lets go of it once lifted', stillDragging === false, { stillDragging });
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(300);
}

// --- tapping a part shows the panel about it --------------------------------
// The sheet stays where the reader put it: a tap changes what it says, not how
// tall it is, so it never rises over the joint the finger is still resting on.
{
  await open(payloads['4-Bar']);
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(900);
  const sheetState = () =>
    page.evaluate(() => document.querySelector('app-left-tabs .panel').dataset.sheetHeight);
  const panelText = () =>
    page
      .locator('app-left-tabs .panel')
      .innerText()
      .catch(() => '');
  const jointPoint = await page.evaluate(() => {
    const rect = document.getElementById('joint_B').getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  });
  record('the sheet starts at its smallest height', (await sheetState()) === 'small');
  await tap(jointPoint.x, jointPoint.y);
  await page.waitForTimeout(700);
  record('tapping a joint shows its panel', /Joint B/.test(await panelText()));
  record('without raising the sheet over it', (await sheetState()) === 'small');

  // A number field asks for the decimal pad, which on an iPhone has no minus,
  // so a sign key sits at the end of the field. Done is Safari's own.
  {
    const field = page.locator('app-left-tabs .panel input[inputmode="decimal"]').first();
    await field.focus();
    await page.waitForTimeout(300);
    const before = await field.inputValue();
    const key = page.getByRole('button', { name: 'Change sign' });
    const spot = await page.evaluate(() => {
      const input = document.activeElement.getBoundingClientRect();
      const textEnd =
        input.right - parseFloat(getComputedStyle(document.activeElement).paddingRight);
      const f = document.activeElement.closest('.mdc-text-field').getBoundingClientRect();
      const k = document.querySelector('.signKey')?.getBoundingClientRect();
      return {
        font: parseFloat(getComputedStyle(document.activeElement).fontSize),
        inside:
          !!k &&
          textEnd <= k.left + 1 &&
          input.right <= f.right + 1 &&
          k.left >= f.left &&
          k.right <= f.right + 1 &&
          k.top >= f.top - 1 &&
          k.bottom <= f.bottom + 1 &&
          document.activeElement
            .closest('.mdc-text-field')
            .contains(document.querySelector('.signKey')),
        rows: document.querySelectorAll('.numberKeys').length,
      };
    });
    record(
      'a number field asks for the decimal pad, with a sign key inside it and no row over the keyboard',
      (await key.count()) === 1 && spot.inside && spot.rows === 0,
      { before, spot }
    );
    record('and reads at 16px, so iOS does not zoom in on it', spot.font >= 16, spot);
    await key.tap();
    await page.waitForTimeout(200);
    const flipped = await field.inputValue();
    record(
      'the sign key turns the number over and keeps the field',
      flipped.trim().startsWith('-') !== before.trim().startsWith('-') &&
        (await field.evaluate((el) => el === document.activeElement)),
      { before, flipped }
    );
    await key.tap();
    await field.blur();
    await page.waitForTimeout(300);
    record(
      'finishing the field takes the key away and gives the text its room back',
      (await key.count()) === 0 &&
        (await field.evaluate((el) => el.style.paddingRight === '' && el.style.boxSizing === '')),
      await field.inputValue()
    );
  }

  // Derived from where the drawing actually is rather than scanned for: the
  // scan kept landing on a link, and a tap on a link is a tap on a part.
  const bare = await page.evaluate(() => {
    const parts = [...document.querySelectorAll('[id^="joint_"], [id^="link_"]')].map((el) =>
      el.getBoundingClientRect()
    );
    const strip = document.querySelector('.topStrip').getBoundingClientRect();
    const top = Math.min(...parts.map((r) => r.top));
    const y = Math.round((strip.bottom + top) / 2);
    for (let x = 20; x < window.innerWidth - 20; x += 6) {
      const el = document.elementFromPoint(x, y);
      if (el && !el.closest('[id^="joint_"], [id^="link_"]') && el.closest('#canvas')) {
        return { x, y };
      }
    }
    return null;
  });
  record('a patch of bare canvas can be found to tap', bare !== null, { bare });
  if (bare) {
    await tap(bare.x, bare.y);
    await page.waitForTimeout(700);
    record('tapping bare canvas puts the panel back', !/Joint B/.test(await panelText()), {
      bare,
      selected: await page.evaluate(
        () =>
          window.ng.getComponent(document.querySelector('app-new-grid')).activeObjService.objType
      ),
    });
  }

  const dragFrom = await page.evaluate(() => {
    const rect = document.getElementById('joint_B').getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: dragFrom.x, y: dragFrom.y, id: 1 }],
  });
  for (let step = 1; step <= 8; step += 1) {
    await page.waitForTimeout(40);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: dragFrom.x + step * 7, y: dragFrom.y - step * 5, id: 1 }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(800);
  record('dragging a joint leaves the sheet where it was', (await sheetState()) === 'small', {
    state: await sheetState(),
  });
}

// --- the library: the whole window, its categories behind one button -------
//
// It used to be a column of chips with a box over them, then one row of chips
// scrolling sideways. Now the library fills the phone, the search sits above
// a Category button, and the categories open as a sheet from the bottom.
{
  await open();
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(700);
  await page.locator('.iconButton').first().click();
  await page.waitForTimeout(400);
  await page.locator('#templatesButton').click();
  await page.waitForTimeout(1400);
  const bars = await page.evaluate(() => {
    const dialog = document.querySelector('#templates').getBoundingClientRect();
    const search = document.querySelector('.searchBox').getBoundingClientRect();
    const category = document.querySelector('.categoryButton').getBoundingClientRect();
    return {
      dialogWidth: Math.round(dialog.width),
      windowWidth: window.innerWidth,
      searchHeight: Math.round(search.height),
      searchAbove: search.bottom <= category.top,
      categoryWidth: Math.round(category.width),
      rail: !!document.querySelector('.rail'),
    };
  });
  record('the library fills the phone', bars.dialogWidth === bars.windowWidth, bars);
  record('the search is above the Category button', bars.searchAbove, bars);
  record('and the side rail is not drawn', !bars.rail, bars);
  await page.locator('.categoryButton').click();
  await page.waitForTimeout(500);
  const sheet = await page.evaluate(() => {
    const box = document.querySelector('.categorySheet')?.getBoundingClientRect();
    return box
      ? {
          bottom: Math.round(box.bottom),
          windowHeight: window.innerHeight,
          rows: document.querySelectorAll('.categorySheet .category').length,
          suggest: !!document.querySelector('.categorySheet .suggestCard button'),
        }
      : null;
  });
  record(
    'Category opens the sections as a sheet at the bottom, with Suggest at its foot',
    !!sheet && Math.abs(sheet.bottom - sheet.windowHeight) <= 2 && sheet.rows > 2 && sheet.suggest,
    sheet
  );
  await page.locator('.categorySheet .category').nth(2).click();
  await page.waitForTimeout(400);
  record(
    'choosing a section closes the sheet',
    (await page.locator('.categorySheet').count()) === 0
  );
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(600);
}

// --- the transport line is a row of controls, not a way to select a machine --
//
// On a phone the transport and the machine's rail sit on the row that selects
// the machine when it is pressed. Selecting a machine clears whatever parts the
// reader had picked, so play, stop, speed and the view controls were each
// undoing a selection on their way past. The transport is the analyses' (in
// Edit a phone puts Play in the panel's title row), so this is asked there.
{
  await open(payloads['4-Bar']);
  await waitForReady(page).catch(() => undefined);
  await page.locator('.tabButton').nth(2).click({ force: true });
  await page.waitForTimeout(1200);
  const selection = () =>
    page.evaluate(() => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return {
        parts: grid.activeObjService.selectedPartRefs.map((ref) => ref.kind + ':' + ref.id),
        type: grid.activeObjService.getSelectedObjType(),
      };
    });
  await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const [first, second] = ['A', 'B'].map((id) =>
      grid.mechanismSrv.joints.find((joint) => joint.id === id)
    );
    grid.activeObjService.replacePartSelection(first);
    grid.activeObjService.togglePartSelection(second);
  });
  await page.waitForTimeout(300);
  const picked = await selection();

  await page.locator('.viewSheetButton').click();
  await page.waitForTimeout(400);
  const afterDrawer = await selection();
  await page.locator('.viewRow', { hasText: 'Fit to View' }).click();
  await page.waitForTimeout(700);
  const afterFit = await selection();
  await page.locator('.playButton').click();
  await page.waitForTimeout(400);
  const afterPlay = await selection();
  await page.locator('.playButton').click();
  await page.waitForTimeout(300);

  record(
    'the view drawer, Fit to view and Play all leave the selection alone',
    picked.parts.length === 2 &&
      [afterDrawer, afterFit, afterPlay].every((state) => state.parts.length === 2),
    { picked, afterDrawer, afterFit, afterPlay }
  );

  // And the row still does what the row is for.
  await page.locator('.mechChip').first().click();
  await page.waitForTimeout(400);
  const afterChip = await selection();
  record(
    'while the machine chip still picks the machine',
    afterChip.type === 'Mechanism',
    afterChip
  );
}

// --- what a phone does with the words spelled out ---------------------------
//
// The app says "Counter-clockwise" and "Center of mass" rather than CCW and
// CoM, which is right and costs width. Two places had no room for it: a message
// carrying two verbs squeezed its sentence into sixty pixels and grew six lines
// tall over whatever was open behind it, and the force setup's name column read
// every one of a drawing's links as "Link D...".
{
  await open(payloads['Three_Machines']);

  await page.evaluate(() => {
    const notify = ng.getComponent(document.querySelector('app-new-grid')).notify;
    notify.news('zoom.links-tiny', 'Objects may be difficult to see at this zoom.', {
      actions: [
        { label: 'Auto-size objects', run: () => undefined },
        { label: 'Fit to view', run: () => undefined },
      ],
    });
    notify.refusal('probe.one', 'A message carrying one verb.', {
      actions: [{ label: 'Undo', run: () => undefined }],
    });
  });
  await page.waitForTimeout(500);
  const overflowBtn = page.locator('.notificationOverflow');
  if (await overflowBtn.count()) {
    await overflowBtn.click();
    await page.waitForTimeout(300);
  }
  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('.notification')].map((card) => ({
      height: Math.round(card.getBoundingClientRect().height),
      verbs: card.querySelectorAll('.notificationAction').length,
    }))
  );
  record(
    'a two-verb message puts its verbs on their own line rather than wrapping the sentence',
    cards.length === 2 && cards.every((card) => card.height <= 80),
    cards
  );
  record(
    'and a one-verb message still fits on one line',
    (cards.find((card) => card.verbs === 1)?.height ?? 99) <= 50,
    cards
  );
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(300);

  // The force setup's own table, where a name is what tells two links apart.
  await page.evaluate(() =>
    ng.getComponent(document.querySelector('app-new-grid')).tabService.setTab(3)
  );
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    const chip = [...document.querySelectorAll('button, .chip, [class*="chip"]')].find((one) =>
      /to set|to fix|fix before/i.test(one.textContent ?? '')
    );
    chip?.click();
  });
  await page.waitForTimeout(1200);
  // The setup opens on what is left to fix, with the masses folded away.
  if ((await page.locator('.massName').count()) === 0) {
    await page.locator('#rightPanel button', { hasText: 'Masses' }).first().click();
    await page.waitForTimeout(600);
  }
  const names = await page.evaluate(() =>
    [...document.querySelectorAll('.massName')].map((one) => ({
      shown: one.textContent.trim(),
      title: one.getAttribute('title'),
      width: Math.round(one.getBoundingClientRect().width),
    }))
  );
  record(
    'the force setup names bodies widely enough to tell them apart',
    names.length > 2 && names.every((one) => one.width >= 80),
    names.slice(0, 3)
  );
  record(
    'and every one of them carries its full name for the ones that still clip',
    names.length > 2 && names.every((one) => one.title === one.shown || one.title?.length > 0),
    names.slice(0, 3)
  );
}

// --- a shared drawing arrives framed above the bottom card -------------------
// The bottom card rises from the bottom edge as a transform, which nothing that
// watches sizes hears, so the drawing was framed for a window without it and
// moved only if some other settle was still watching when the card stopped.
// About one load in five it was not: the linkage sat fifty pixels low, off
// center in the space above the card. A race, so it is asked of several loads.
// A drawing arrives in Edit, where the card on the bottom is the sheet.
{
  const offsets = [];
  for (let load = 0; load < 6; load++) {
    await open(payloads['4-Bar']);
    await waitForReady(page).catch(() => undefined);
    await page.waitForTimeout(1400);
    offsets.push(
      await page.evaluate(() => {
        const top = document.querySelector('[data-canvas-inset="top"]').getBoundingClientRect();
        const card = document.querySelector('app-left-tabs .panel')?.getBoundingClientRect();
        const joints = [...document.querySelectorAll('#canvas [id^="joint_"]')].map((one) =>
          one.getBoundingClientRect()
        );
        if (!card || joints.length === 0) return null;
        const drawn =
          (Math.min(...joints.map((b) => b.top)) + Math.max(...joints.map((b) => b.bottom))) / 2;
        return Math.round(drawn - (top.bottom + card.top) / 2);
      })
    );
  }
  record(
    'a shared drawing is framed in the space above the sheet, every load',
    offsets.every((offset) => offset !== null && Math.abs(offset) <= 20),
    offsets
  );
}

// --- realistic Safari viewport checks (390x664): sign key, zoom stability,
//     playing small sheet, expandable analysis plots, force setup & tutorial --
{
  const safariCtx = await browser.newContext({
    ...devices['iPhone 13'],
    viewport: { width: 390, height: 664 },
  });
  await startQuiet(safariCtx);
  const sPage = await safariCtx.newPage();
  sPage.on('pageerror', (error) => errors.push(String(error)));

  await sPage.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(sPage).catch(() => undefined);
  await sPage.waitForTimeout(900);

  await sPage.locator('#joint_A').tap({ force: true });
  await sPage.waitForTimeout(650);
  const jointLayout = await sPage.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const panel = rect('.panel.sheet');
    const play = rect('.sheetPlay');
    const [ground, drive] = [...document.querySelectorAll('.statePrimaryGroup .stateItem')].map(
      (el) => el.getBoundingClientRect()
    );
    const trash = rect('.compactHead button[aria-label="Delete Joint"]');
    const lock = rect('.compactHead button[aria-label="Lock"]');
    return {
      playCenter:
        play.top -
        panel.top +
        parseFloat(getComputedStyle(document.querySelector('.sheetPlay')).borderTopRightRadius),
      insetDiff: Math.abs(play.top - panel.top - (panel.right - play.right)),
      between: drive.left - ground.right,
      outer: ground.left - panel.left,
      separate: trash.right < lock.left && lock.right < play.left,
      footer: !!document.querySelector('.phoneDeleteBand'),
    };
  });
  record(
    'the joint title keeps Delete apart from Play and groups the switches evenly',
    jointLayout.insetDiff < 1 &&
      Math.abs(jointLayout.playCenter - parseFloat(small.radius)) < 1 &&
      jointLayout.separate &&
      !jointLayout.footer &&
      jointLayout.between > 8 &&
      jointLayout.between <= jointLayout.outer + 10,
    jointLayout
  );
  await sPage.getByRole('button', { name: 'Delete Joint', exact: true }).tap();
  await sPage.waitForTimeout(500);
  record(
    'the title action deletes the selected joint',
    (await sPage.locator('#joint_A').count()) === 0
  );
  await sPage.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(sPage);
  await sPage.waitForTimeout(900);

  // The invalid choice sits near the bottom of the sheet. Its explanation
  // and corrective action must arrive together without another swipe.
  await sPage.locator('#joint_C').tap({ force: true });
  await sPage.waitForTimeout(600);
  await sPage.locator('.sheetHandle').tap();
  await sPage.waitForTimeout(650);
  await sPage
    .locator('#editWrapper segmented-block button', { hasText: 'Pin-in-slot' })
    .first()
    .tap();
  const notice = sPage.locator('#editWrapper segmented-block + app-panel-notice');
  await notice.waitFor({ state: 'visible' });
  await sPage.waitForTimeout(350);
  const noticeBox = await notice.boundingBox();
  record(
    'the slot warning and its fix are fully visible',
    noticeBox && noticeBox.y + noticeBox.height <= 664,
    noticeBox
  );
  await sPage.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(sPage);
  await sPage.waitForTimeout(900);

  // A visible starting pose says nothing about the far side of the
  // crank's circle. Sample a full 10 RPM cycle after the panel settles.
  const playEdit = sPage.locator('.sheetPlay');
  await playEdit.tap();
  await sPage.waitForTimeout(750);
  const cycle = await sPage.evaluate(async () => {
    const joints = ['A', 'B', 'C', 'D'].map((id) => document.getElementById('joint_' + id));
    const panel = document.querySelector('app-left-tabs .panel');
    const start = performance.now();
    const positions = new Set();
    let clipped = 0;
    do {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const top = panel.getBoundingClientRect().top;
      for (const joint of joints) {
        const r = joint.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        if (joint.id === 'joint_B') positions.add(Math.round(x));
        if (x < 0 || x > innerWidth || y < 60 || y > top) clipped++;
      }
    } while (performance.now() - start < 6200);
    return { clipped, positions: positions.size, height: panel.getBoundingClientRect().height };
  });
  await playEdit.tap();
  record(
    'Edit playback keeps the overview compact and all four joints visible for a cycle',
    cycle.clipped === 0 && cycle.positions > 10 && cycle.height < 120,
    cycle
  );
  await sPage.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(sPage);
  await sPage.waitForTimeout(900);

  // 1. Angle sign key sits beside the padlock without overlapping it, Length
  //    carries no sign key, and focusing Angle preserves the drawing's zoom.
  await sPage.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const link = grid.mechanismSrv.links.find((l) => l.name === 'AB') ?? grid.mechanismSrv.links[0];
    grid.activeObjService.replacePartSelection(link);
  });
  await sPage.waitForTimeout(500);
  await sPage.locator('app-left-tabs .sheetHandle').click();
  await sPage.waitForTimeout(600);
  const zoomBefore = await sPage.evaluate(() =>
    window.ng.getComponent(document.querySelector('app-new-grid')).svgGrid.getZoom()
  );
  const lengthInput = sPage.locator('app-edit-panel input[data-unsigned]').first();
  await lengthInput.focus();
  await sPage.waitForTimeout(250);
  const lengthSignCount = await sPage.locator('.signKey').count();
  await lengthInput.blur();
  await sPage.waitForTimeout(200);

  const angleInput = sPage
    .locator('app-edit-panel input[inputmode="decimal"]:not([data-unsigned])')
    .first();
  await angleInput.focus();
  await sPage.waitForTimeout(450);
  const signVsLock = await sPage.evaluate(() => {
    const sign = document.querySelector('.signKey')?.getBoundingClientRect();
    const lock = document.querySelector('[data-hold-toggle="angle"]')?.getBoundingClientRect();
    const zoom = window.ng.getComponent(document.querySelector('app-new-grid')).svgGrid.getZoom();
    return {
      sign: sign ? { l: Math.round(sign.left), r: Math.round(sign.right) } : null,
      lock: lock ? { l: Math.round(lock.left), r: Math.round(lock.right) } : null,
      separated: !!sign && !!lock && sign.right <= lock.left + 1,
      zoom,
    };
  });
  await sPage.locator('.signKey').click();
  await sPage.waitForTimeout(200);
  const lockPressedAfterSign = await sPage
    .locator('[data-hold-toggle="angle"]')
    .getAttribute('aria-pressed');
  await angleInput.blur();
  await sPage.waitForTimeout(300);

  record(
    'unsigned Length shows no sign key, and Angle sign key stays clear of the lock',
    lengthSignCount === 0 && signVsLock.separated && lockPressedAfterSign !== 'true',
    { lengthSignCount, signVsLock, lockPressedAfterSign }
  );
  record(
    'focusing a field keeps the drawing zoom steady instead of shrinking it',
    Math.abs(signVsLock.zoom - zoomBefore) < 0.001,
    { zoomBefore, zoomAfter: signVsLock.zoom }
  );

  // 2. Playing with a link selected keeps the Small sheet compact (no disabled
  //    Geometry peeking below the playback banner).
  await sPage.locator('app-left-tabs .sheetHandle').click();
  await sPage.waitForTimeout(500);
  await sPage.locator('app-left-tabs .sheetPlay').click();
  await sPage.waitForTimeout(600);
  const playingSmall = await sPage.evaluate(() => {
    const panel = document.querySelector('app-left-tabs .panel');
    const rect = panel.getBoundingClientRect();
    const noPeek = !!panel.querySelector('[data-sheet-no-peek]');
    const banner = panel.querySelector('.editBanner');
    const reset = banner.querySelector('.bannerAction button');
    return {
      height: Math.round(rect.height),
      noPeek,
      background: getComputedStyle(banner).backgroundColor,
      border: getComputedStyle(reset).borderTopWidth,
      target: reset.getBoundingClientRect().height,
    };
  });
  await sPage.locator('app-left-tabs .sheetPlay').click();
  await sPage.waitForTimeout(400);
  record(
    'playing with a link selected keeps the collapsed sheet compact without Geometry peeking',
    playingSmall.noPeek && playingSmall.height <= 190,
    playingSmall
  );

  record(
    'Return to Start is an unboxed text action with a full touch target',
    playingSmall.background === 'rgba(0, 0, 0, 0)' &&
      playingSmall.border === '0px' &&
      playingSmall.target >= 44,
    playingSmall
  );

  // 3. Kinematic Analysis keeps three stops (Small -> Half -> Full) on Joint B,
  //    shows the full time axis at Half, and grows the plot with a second tap on the handle.
  await sPage.locator('.tabButton').nth(2).click({ force: true });
  await sPage.waitForTimeout(900);
  await sPage.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const jointB = grid.mechanismSrv.joints.find((j) => j.id === 'B');
    grid.activeObjService.replacePartSelection(jointB);
  });
  await sPage.waitForTimeout(600);
  await sPage.locator('app-left-tabs .sheetHandle').click();
  await sPage.waitForTimeout(700);
  const halfMetrics = await sPage.evaluate(() => {
    const panel = document.querySelector('app-left-tabs .panel');
    const chart = panel.querySelector('app-analysis-apex-chart svg.apexcharts-svg');
    const rail = document.querySelector('.playbackRow')?.getBoundingClientRect();
    const tabs = [...panel.querySelectorAll('.graphTabBar .seriesSplit button')].map((b) => ({
      text: b.textContent.trim(),
      clipped: b.scrollWidth > b.clientWidth + 1,
    }));
    return {
      stop: panel.dataset.sheetHeight,
      plotHeight: chart ? Math.round(chart.getBoundingClientRect().height) : 0,
      plotClearsRail:
        !!chart &&
        !!rail &&
        Math.round(chart.getBoundingClientRect().bottom) <= Math.round(rail.top) + 2,
      tabs,
    };
  });
  await sPage.getByRole('button', { name: 'Panel, Half. Show more' }).tap();
  await sPage.waitForTimeout(700);
  const fullMetrics = await sPage.evaluate(() => {
    const panel = document.querySelector('app-left-tabs .panel');
    const chart = panel.querySelector('app-analysis-apex-chart svg.apexcharts-svg');
    return {
      stop: panel.dataset.sheetHeight,
      plotHeight: chart ? Math.round(chart.getBoundingClientRect().height) : 0,
    };
  });
  record(
    'Kinematic Analysis offers a readable Half chart and expands cleanly to Full',
    halfMetrics.stop === 'half' &&
      halfMetrics.plotHeight >= 115 &&
      halfMetrics.plotClearsRail &&
      halfMetrics.tabs.every((t) => !t.clipped) &&
      fullMetrics.stop === 'full' &&
      fullMetrics.plotHeight >= halfMetrics.plotHeight + 40,
    { halfMetrics, fullMetrics }
  );

  // Switching graph pills on phone slides horizontally (no vertical unroll),
  // and touch Kinematic Analysis omits the Edit-mode Attach Tracer / Force strip.
  // Joint B opens on Velocity (index 1), so Acceleration (index 2) slides from
  // the right and Position (index 0) slides back from the left.
  await sPage.locator('app-left-tabs .phoneGraphTabs button').nth(2).tap();
  await sPage.waitForTimeout(100);
  const slideRight = await sPage.evaluate(() => {
    const inner = document.querySelector(
      'app-left-tabs app-analysis-graph-section:not(.phoneHidden) .graphBodyInner'
    );
    return !!inner && inner.classList.contains('slideFromRight');
  });
  await sPage.locator('app-left-tabs .phoneGraphTabs button').nth(0).tap();
  await sPage.waitForTimeout(100);
  const slideLeft = await sPage.evaluate(() => {
    const inner = document.querySelector(
      'app-left-tabs app-analysis-graph-section:not(.phoneHidden) .graphBodyInner'
    );
    return !!inner && inner.classList.contains('slideFromLeft');
  });
  await sPage.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const link = grid.mechanismSrv.links[0];
    grid.activeObjService.replacePartSelection(link);
  });
  await sPage.waitForTimeout(400);
  const analysisAttachCount = await sPage.evaluate(
    () => document.querySelectorAll('app-left-tabs .analysisAttach').length
  );
  record(
    'phone Kinematic Analysis slides graphs horizontally between pills and omits Attach buttons',
    slideRight && slideLeft && analysisAttachCount === 0,
    { slideRight, slideLeft, analysisAttachCount }
  );

  // 4. Force Analysis Setup shows all suggested fixes above the viewport edge,
  //    and switching to Edit closes the drawer automatically.
  await sPage.locator('.tabButton').nth(3).click({ force: true });
  await sPage.waitForTimeout(900);
  const setupFixes = await sPage.evaluate(() => {
    const drawer = document.querySelector('#rightPanel')?.getBoundingClientRect();
    const fixes = [...document.querySelectorAll('#rightPanel .issueFix')].map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent.trim(), bottom: Math.round(r.bottom) };
    });
    return {
      drawerBottom: drawer ? Math.round(drawer.bottom) : 0,
      windowHeight: window.innerHeight,
      fixes,
    };
  });
  record(
    'Force Analysis Setup keeps all suggested fixes visible inside the viewport',
    setupFixes.fixes.length >= 2 &&
      setupFixes.fixes.every((f) => f.bottom <= setupFixes.windowHeight),
    setupFixes
  );

  await sPage.locator('.tabButton').nth(1).click({ force: true });
  await sPage.waitForTimeout(600);
  const drawerClosedOnModeSwitch = await sPage.evaluate(() => {
    const drawer = document.querySelector('#rightPanel');
    if (!drawer) return true;
    const rect = drawer.getBoundingClientRect();
    return rect.left >= window.innerWidth - 2 || rect.width === 0;
  });
  record('switching modes closes an open Force Analysis Setup drawer', drawerClosedOnModeSwitch);

  // 5. Top-mounted tutorial card floats below the nav bar, leaves the bottom sheet unbanded,
  //    and folds into a compact one-line bar on tap.
  await sPage.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sPage.waitForTimeout(900);
  await sPage.locator('.iconButton').first().click();
  await sPage.waitForTimeout(300);
  await sPage.locator('#tutorialButton').click();
  await sPage.waitForTimeout(700);
  await sPage.locator('.lessonCard [data-lesson="four-bar"] button').click();
  await sPage.waitForTimeout(700);
  const topPlacement = await sPage.evaluate(() => {
    const strip = document.querySelector('.topStrip')?.getBoundingClientRect();
    const tut = document.querySelector('#rightPanel.soleTutorial')?.getBoundingClientRect();
    const sheet = document.querySelector('.panel.sheet');
    const sheetRect = sheet?.getBoundingClientRect();
    return {
      stripBottom: strip ? Math.round(strip.bottom) : 0,
      tutTop: tut ? Math.round(tut.top) : 0,
      tutBottom: tut ? Math.round(tut.bottom) : 0,
      sheetTop: sheetRect ? Math.round(sheetRect.top) : 0,
      sheetBanded: sheet?.classList.contains('banded') ?? true,
    };
  });
  record(
    'active phone tutorial floats below the top strip with an unbanded bottom sheet',
    topPlacement.tutTop >= topPlacement.stripBottom &&
      topPlacement.tutTop <= topPlacement.stripBottom + 16 &&
      !topPlacement.sheetBanded &&
      topPlacement.sheetTop - topPlacement.tutBottom >= 80,
    topPlacement
  );

  const tutExpanded = await sPage
    .locator('app-tutorial-panel .tutorialCard')
    .evaluate((el) => Math.round(el.getBoundingClientRect().height));
  const sheetHeightBeforeFold = await sPage
    .locator('.panel.sheet')
    .evaluate((el) => Math.round(el.getBoundingClientRect().height));
  await sPage.locator('app-tutorial-panel button.stepCount').click();
  await sPage.waitForTimeout(400);
  const tutCollapsed = await sPage
    .locator('app-tutorial-panel .tutorialCard')
    .evaluate((el) => Math.round(el.getBoundingClientRect().height));
  const sheetHeightAfterFold = await sPage
    .locator('.panel.sheet')
    .evaluate((el) => Math.round(el.getBoundingClientRect().height));
  record(
    'tapping the tutorial header folds it into a compact one-line bar',
    tutExpanded > 110 &&
      tutCollapsed <= 64 &&
      Math.abs(sheetHeightBeforeFold - sheetHeightAfterFold) <= 2,
    { tutExpanded, tutCollapsed, sheetHeightBeforeFold, sheetHeightAfterFold }
  );

  await sPage.locator('app-tutorial-panel button.stepCount').tap();
  await sPage.waitForTimeout(300);
  const optsBtn = sPage.getByRole('button', { name: 'Tutorial Options' });
  await optsBtn.tap();
  await sPage.waitForTimeout(250);
  const optsPopover = await sPage.evaluate(() => {
    const btn = document
      .querySelector('app-tutorial-panel .optionsButton')
      ?.getBoundingClientRect();
    const menu = document.querySelector('app-tutorial-panel .cardOptions')?.getBoundingClientRect();
    return {
      btnBottom: btn ? Math.round(btn.bottom) : 0,
      menuTop: menu ? Math.round(menu.top) : 0,
      menuBottom: menu ? Math.round(menu.bottom) : 0,
      innerHeight: window.innerHeight,
    };
  });
  record(
    'top tutorial options popover opens downward inside the viewport',
    optsPopover.menuTop >= optsPopover.btnBottom - 2 &&
      optsPopover.menuBottom <= optsPopover.innerHeight,
    optsPopover
  );
  await optsBtn.tap();
  await sPage.waitForTimeout(200);

  const details = sPage.getByRole('button', { name: 'Step details' });
  await details.tap();
  await sPage.waitForTimeout(400);
  const addLink = sPage.getByRole('button', { name: 'Add Link', exact: true });
  const addReachable = await addLink.evaluate((button) => {
    const { left, top, width, height, bottom } = button.getBoundingClientRect();
    return (
      bottom <= innerHeight &&
      button.contains(document.elementFromPoint(left + width / 2, top + height / 2))
    );
  });
  record('Step details leaves the highlighted Add Link button reachable', addReachable);
  await details.tap();
  await sPage.waitForTimeout(300);
  await addLink.tap();
  const clearBand = await sPage.evaluate(() => {
    const tut = document.querySelector('#rightPanel.soleTutorial')?.getBoundingClientRect();
    const sheet = document.querySelector('.panel.sheet')?.getBoundingClientRect();
    return {
      top: tut ? Math.round(tut.bottom) : 180,
      bottom: sheet ? Math.round(sheet.top) : 480,
    };
  });
  const midY = Math.round((clearBand.top + clearBand.bottom) / 2);
  await sPage.touchscreen.tap(110, midY);
  await sPage.touchscreen.tap(260, midY - 30);
  await sPage.locator('#joint_B').waitFor({ state: 'visible', timeout: 4000 });
  record(
    'two taps draw a link with the tutorial open',
    (await sPage.locator('#joint_A').isVisible()) && (await sPage.locator('#joint_B').isVisible())
  );
  record(
    'mobile tutorial header has no top-left exit icon',
    (await sPage.locator('app-tutorial-panel .phoneHead .backLink').count()) === 0
  );

  // Closing the tutorial leaves no resume bar in the bottom sheet; reopening
  // Tutorials from the Project menu highlights the in-progress lesson and keeps
  // the Tutorials header pinned while long sections scroll.
  await sPage.locator('app-tutorial-panel .closeCard button').tap();
  await sPage.waitForTimeout(350);
  record(
    'closing the tutorial leaves no resume bar in the bottom sheet',
    (await sPage.locator('.resumeCard').count()) === 0
  );
  await sPage.locator('.iconButton').first().tap();
  await sPage.waitForTimeout(250);
  record(
    'Project menu marks Tutorials as resumable after closing',
    (await sPage.locator('#tutorialButton').innerText()).includes('Resume')
  );
  await sPage.locator('#tutorialButton').tap();
  await sPage.waitForTimeout(450);
  record(
    'Tutorials menu leads with the in-progress Continue card',
    (await sPage.locator('.resumeLessonCard').isVisible()) &&
      (await sPage.locator('.resumeSection').innerText()).includes('Four-Bar')
  );
  // Expanding Slides and Slots and scrolling keeps the Tutorials title header visible.
  await sPage
    .locator('.lessonCard .panel-header__toggle')
    .filter({ hasText: 'Slides and Slots' })
    .tap();
  await sPage.waitForTimeout(350);
  const stickyHead = await sPage.evaluate(() => {
    const body = document.querySelector('.lessonCard .lessonBody');
    const head = document.querySelector('.lessonCard .lessonHead');
    if (!body || !head) return null;
    const before = Math.round(head.getBoundingClientRect().top);
    body.scrollTop = 200;
    const after = Math.round(head.getBoundingClientRect().top);
    return { before, after, scrollTop: Math.round(body.scrollTop) };
  });
  record(
    'Tutorials header stays pinned while scrolling Slides and Slots',
    !!stickyHead && Math.abs(stickyHead.before - stickyHead.after) <= 1,
    stickyHead
  );
  await sPage.evaluate(() => {
    const body = document.querySelector('.lessonCard .lessonBody');
    if (body) body.scrollTop = 0;
  });
  await sPage.waitForTimeout(150);
  await sPage.locator('.resumeLessonCard').tap();
  await sPage.waitForTimeout(400);
  record(
    'tapping Continue resumes the tutorial on the existing drawing',
    (await sPage.locator('app-tutorial-panel .tutorialCard').isVisible()) &&
      (await sPage.locator('#joint_A').isVisible())
  );

  await sPage.close();
  await safariCtx.close();
}

record('nothing threw', errors.length === 0, errors.slice(0, 3));

// --- the first visit ---------------------------------------------------------
// Its own context, because every other check above seeds the flag that says
// this reader has been here before.
{
  const newcomer = await browser.newContext({ ...devices['iPhone 13'] });
  const firstTime = await newcomer.newPage();
  await firstTime.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await firstTime.goto(BASE, { waitUntil: 'domcontentloaded' });
  await firstTime.waitForTimeout(3000);
  record(
    'a first visit leaves the tutorial closed',
    (await firstTime.locator('app-tutorial-panel').count()) === 0
  );
  record(
    'toolbar icons load even without Google Fonts',
    await firstTime.evaluate(async () => {
      const icons = await document.fonts.load('24px "Material Icons"');
      return icons.length > 0 && icons.every((font) => font.status === 'loaded');
    })
  );
  await firstTime.close();

  const shared = await newcomer.newPage();
  await shared.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
  await shared.waitForTimeout(3000);
  // Arriving by a shared link means arriving to look at that, and a tutorial
  // about drawing your first bar is an interruption rather than a welcome.
  record(
    'but not over a mechanism someone sent you',
    (await shared.locator('app-tutorial-panel').count()) === 0
  );
  await shared.close();
  await newcomer.close();
}

console.log(`\n${results.filter(([, ok]) => ok).length}/${results.length} checks passed`);
await browser.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
