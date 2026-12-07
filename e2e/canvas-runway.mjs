/**
 * The canvas's runway on an iPhone (#396).
 *
 * iOS 26 Safari paints only ordinary page content under its status bar and its
 * floating address bar, so on an iPhone the canvas is page content a screen
 * tall plus a margin past each edge, with the page held scrolled to the top
 * margin (`CanvasRunwayService`). Chromium has no such bars, so the runway is
 * forced on here through `pmksCanvasRunway`, and what is checked is that the
 * app still works on it: a tap and a drag land where the finger is, the
 * drawing is framed above the sheet rather than under the status bar, a field
 * takes the app back to its fixed layout without the drawing moving, and
 * nothing a finger does scrolls the page.
 *
 * Whether Safari really paints under its bars can only be seen on the
 * hardware; `/assets/edge-test.html` on a deploy preview is how that was read.
 *
 *   PMKS_BASE_URL=http://localhost:4200 node e2e/canvas-runway.mjs
 */

const playwright = process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright';
const { chromium, devices } = await import(playwright + '/node_modules/playwright/index.mjs');
import { openMechanism } from './app-ready.mjs';
import { startQuiet } from './quiet-start.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? process.env.PMKS_URL ?? 'http://localhost:4200';
const RUNWAY = 80;
const results = [];
const record = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'] });
await startQuiet(context);
await context.addInitScript(() => localStorage.setItem('pmksCanvasRunway', 'on'));
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

const state = () =>
  page.evaluate(() => {
    const canvas = document.getElementById('canvas').getBoundingClientRect();
    return {
      runway: document.documentElement.classList.contains('canvasRunway'),
      scrollX: Math.round(scrollX),
      scrollY: Math.round(scrollY),
      top: Math.round(canvas.top),
      bottom: Math.round(canvas.bottom),
      inner: innerHeight,
    };
  });
const jointAt = (id) =>
  page.evaluate((id) => {
    for (const el of document.querySelectorAll('#jointHolder > svg')) {
      if (el.querySelector('[id^="joint_"]')?.id !== 'joint_' + id) continue;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  }, id);
const model = (id) =>
  page.evaluate((id) => {
    const j = ng
      .getComponent(document.querySelector('app-new-grid'))
      .mechanismSrv.joints.find((j) => j.id === id);
    return { x: j.x, y: j.y };
  }, id);
const panelText = () => page.locator('app-left-tabs .panel').innerText();

try {
  await openMechanism(page, BASE + '/?' + TEMPLATE_LINKAGES['4-Bar']);
  await page.waitForTimeout(1200);

  const laid = await state();
  record(
    'the canvas lies on its runway: past the top of the window and past the bottom of the screen',
    laid.runway && laid.scrollY === RUNWAY && laid.top === -RUNWAY && laid.bottom > laid.inner,
    laid
  );

  // Nothing between the page and the canvas may clip it. Chromium hands a
  // hidden body's overflow to the page and paints the runway either way;
  // Safari kept it on the body, which cut the canvas off at the window's
  // edges, so what is checked is the overflow each box declares.
  const boxes = () =>
    page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const body = getComputedStyle(document.body);
      return {
        root: root.overflowY,
        rootPosition: root.position,
        body: body.overflowY,
        clipped: [...document.querySelectorAll('app-root, app-new-grid')]
          .map((el) => getComputedStyle(el))
          .some((s) => s.overflowY !== 'visible' || s.position === 'fixed'),
      };
    });
  const clip = await boxes();
  record(
    'nothing clips the runway: the root is hidden to a finger, the body and what holds the canvas are not',
    clip.root === 'hidden' &&
      clip.rootPosition === 'static' &&
      clip.body === 'visible' &&
      !clip.clipped,
    clip
  );
  await page.evaluate(() => document.documentElement.classList.add('cdk-global-scrollblock'));
  const blocked = await boxes();
  await page.evaluate(() => document.documentElement.classList.remove('cdk-global-scrollblock'));
  record(
    "a dialog's scroll block does not make the root fixed, which would clip the canvas behind it",
    blocked.rootPosition === 'static' && blocked.root === 'hidden',
    blocked
  );

  // On the hardware, Safari painted solid bars over the runway at both edges
  // for as long as the page held an open popover (the empty notification
  // stack) or a shut drawer still laid out on the bottom edge: hidden, slid
  // off and zero tall did not count as gone, only `display: none` did.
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
    stack.notifications.news('runway-probe', 'A message, to see the stack come and go.', {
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

  const chrome = await page.evaluate(() => {
    const strip = document.querySelector('.topStrip').getBoundingClientRect();
    const sheet = document.querySelector('.panel.sheet').getBoundingClientRect();
    return {
      stripTop: Math.round(strip.top),
      stripLeft: Math.round(strip.left),
      sheetGap: Math.round(innerHeight - sheet.bottom),
    };
  });
  record(
    'the cards stand where they do off the runway: the strip its gap from the top, the sheet its gap from the bottom',
    chrome.stripTop === chrome.stripLeft && chrome.sheetGap === chrome.stripLeft,
    chrome
  );

  const framed = await page.evaluate(() => {
    const sheet = document.querySelector('.panel.sheet').getBoundingClientRect();
    const strip = document.querySelector('.topStrip').getBoundingClientRect();
    const boxes = [...document.querySelectorAll('#jointHolder > svg')].map((el) =>
      el.getBoundingClientRect()
    );
    return {
      top: Math.min(...boxes.map((b) => b.top)),
      bottom: Math.max(...boxes.map((b) => b.bottom)),
      stripBottom: strip.bottom,
      sheetTop: sheet.top,
    };
  });
  record(
    'the drawing is framed between the top strip and the sheet, not under the status bar',
    framed.top >= framed.stripBottom - 1 && framed.bottom <= framed.sheetTop + 1,
    framed
  );

  const b = await jointAt('B');
  await page.touchscreen.tap(b.x, b.y);
  await page.waitForTimeout(700);
  record('a tap on a joint selects that joint', /Joint B/.test(await panelText()));

  // A drag of 60px straight down moves the joint by 60px of screen, which a
  // conversion that forgot the runway would put 80px off.
  const before = await model('B');
  const start = await jointAt('B');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: start.x, y: start.y, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: start.x, y: start.y + i * 10, id: 1 }],
    });
    await page.waitForTimeout(40);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(500);
  const end = await jointAt('B');
  const after = await model('B');
  record(
    'a dragged joint ends under the finger',
    Math.abs(end.x - start.x) < 6 && Math.abs(end.y - (start.y + 60)) < 6,
    { start, end }
  );
  record('and it moved in the drawing, downward', after.y < before.y, { before, after });

  // Edit's panel for B has number fields: focus one, as a tap would.
  const field = page.locator('app-left-tabs .panel input[inputmode="decimal"]').first();
  const jointBefore = await jointAt('B');
  await field.focus();
  await page.waitForTimeout(300);
  const typing = await state();
  const jointTyping = await jointAt('B');
  record(
    'a field takes the app off its runway, where the keyboard was built for',
    !typing.runway && typing.scrollY === 0 && typing.top === 0,
    typing
  );
  record(
    'and the drawing does not move when it does',
    Math.abs(jointTyping.y - jointBefore.y) < 1.5 && Math.abs(jointTyping.x - jointBefore.x) < 1.5,
    { jointBefore, jointTyping }
  );
  await field.blur();
  await page.waitForTimeout(300);
  const back = await state();
  const jointBack = await jointAt('B');
  record(
    'finishing the field lays it back on the runway, the drawing still where it was',
    back.runway &&
      back.scrollY === RUNWAY &&
      Math.abs(jointBack.y - jointBefore.y) < 1.5 &&
      Math.abs(jointBack.x - jointBefore.x) < 1.5,
    { back, jointBefore, jointBack }
  );

  // Anything that scrolls the page is put back; a finger never could.
  await page.evaluate(() => window.scrollTo(30, 10));
  await page.waitForTimeout(300);
  const held = await state();
  record(
    'a page scrolled by anything else is put back on the runway',
    held.scrollY === RUNWAY && held.scrollX === 0,
    held
  );
  const sheet = await page.locator('.panel.sheet').boundingBox();
  const cdp2 = await context.newCDPSession(page);
  const x = sheet.x + sheet.width - 30;
  const y = sheet.y + 120;
  await cdp2.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }],
  });
  for (let i = 1; i <= 6; i++) {
    await cdp2.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x - i * 20, y, id: 1 }],
    });
    await page.waitForTimeout(30);
  }
  await cdp2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp2.detach();
  await page.waitForTimeout(400);
  const swiped = await state();
  record(
    'a sideways swipe on the sheet leaves the page where it was (#298)',
    swiped.scrollX === 0 && swiped.scrollY === RUNWAY,
    swiped
  );

  // Opened out, the sheet runs on under the browser's bottom bar, as the
  // canvas does, and its last row can still be scrolled up clear of the bar.
  const sheetPage = () =>
    page.evaluate(async () => {
      const sheet = document.querySelector('.panel.sheet');
      const scroller = [...sheet.querySelectorAll('.page1, .page2, .page3')].find(
        (one) => one.offsetParent
      );
      scroller.scrollTop = scroller.scrollHeight;
      await new Promise((done) => requestAnimationFrame(() => done()));
      const last = scroller.lastElementChild.getBoundingClientRect();
      return {
        position: getComputedStyle(sheet).position,
        foot: parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue('--runway-foot')
        ),
        bottom: Math.round(scroller.getBoundingClientRect().bottom),
        inner: innerHeight,
        lastRowBottom: Math.round(last.bottom),
      };
    });
  const floating = await sheetPage();
  record(
    'at Small the sheet stops at its own foot, above the bottom of the window',
    floating.position === 'absolute' && floating.bottom < floating.inner,
    floating
  );
  const grip = await page.locator('.sheetHandle').boundingBox();
  const lift = await context.newCDPSession(page);
  const gx = grip.x + grip.width / 2;
  const gy = grip.y + grip.height / 2;
  await lift.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: gx, y: gy, id: 1 }],
  });
  for (let i = 1; i <= 10; i++) {
    await lift.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: gx, y: gy - (i * (gy - 150)) / 10, id: 1 }],
    });
    await page.waitForTimeout(30);
  }
  await lift.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await lift.detach();
  await page.waitForTimeout(1200);
  const opened = await sheetPage();
  record(
    'opened, its page runs on under the bottom bar, and its last row scrolls up to the bar',
    opened.foot > 0 &&
      Math.abs(opened.bottom - (opened.inner + opened.foot)) <= 1 &&
      Math.abs(opened.lastRowBottom - opened.inner) <= 2,
    opened
  );
  await page.screenshot({ path: 'artifacts/canvas-runway-sheet-open.png' }).catch(() => {});

  // A wider window is not a phone: the canvas comes off the runway.
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(600);
  const desk = await state();
  record(
    'a window wider than a phone takes the canvas off the runway',
    !desk.runway && desk.scrollY === 0 && desk.top === 0,
    desk
  );
  await page.screenshot({ path: 'artifacts/canvas-runway-desk.png' }).catch(() => {});
  record('nothing threw', errors.length === 0, errors);
} catch (error) {
  record('suite completed', false, String(error));
} finally {
  await browser.close();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
