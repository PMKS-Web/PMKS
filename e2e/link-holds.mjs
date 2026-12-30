/**
 * Holding a bar's length or angle, exercised the way a hand would.
 *
 * Right-click a bar and hold its length; drag one of its joints and watch it
 * ride the arc about the other, with the amber guide drawn; hover the Link
 * Length field and see the hairline dimension; click the angle padlock and
 * watch the hold move over with a message that offers the way back; hold a
 * second bar so a joint has nowhere to go, and watch that drag refuse with a
 * red ring and a Release all button; undo, and watch the hold come off -- which
 * proves it rides the URL. Then the same thing for a cylinder, whose held pair
 * is its two mounts rather than any link's own joints. Last, pause away from
 * the start: the chips stand down, and the start will not move onto a pose
 * that turns a fixed angle.
 *
 *   PMKS_BASE_URL=<origin> node e2e/link-holds.mjs
 */
import { mkdirSync } from 'node:fs';

const playwright = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const { chromium } = playwright;
import { waitForReady } from './app-ready.mjs';
import { filmstrip, contactSheet } from './filmstrip.mjs';
import { inAngular } from './in-angular.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/link-holds';
mkdirSync(OUT, { recursive: true });

// The stock four-bar: ground A, crank AB, coupler BC, rocker CD, ground D.
const FOUR_BAR =
  '0P.TY.K,0.101.MA,A,0mv,0VU,0.GB,B,0e_,E6,0.GC,C,l1,WW,0.KD,D,qD,0Pk,0..YRAB,AB,Fe,Fe,0ix,08i,c5cae9,A,B,,.YRBC,BC,Fe,Fe,32,NJ,303e9f,B,C,,.YRCD,CD,Fe,Fe,nd,3P,0d125a,C,D,,...JBq';

// The Gate 5 boom: ground O and G, boom O->C, and the ram G->C that drives it.
// Its mounts are G and C; N and P are its interior, placed by the layout.
const CYLINDER_BOOM =
  '2v.Ay,Fe.5,0.1011.4O,O,0,0,0.0C,C,0,_W,0.4G,G,ku,0,0.0N,N,Ju,Z-,0.8P,P,R0,QX,0.ZS,S,R0,QX,0,GN,G,N..YROC,OC,0,0,0,VG,303e9f,O,C,,.YRGN,GN,0,0,XO,I0,0d125a,G,N,,.YRPC,PC,0,0,DW,iW,26A69A,P,C,,.YPPS,PS,0,0,0,0,,P,S,,...N_X*2LpxmY';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const grid = () => `ng.getComponent(document.querySelector('app-new-grid'))`;

const jointOnScreen = (id) =>
  page.evaluate((jointId) => {
    const el = document.querySelector(`#joint_${jointId}`)?.closest('svg[x]');
    const rect = el.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, id);

const jointModel = (id) =>
  page.evaluate((jointId) => {
    const c = ng.getComponent(document.querySelector('app-new-grid'));
    const joint = c.mechanismSrv.joints.find((j) => j.id === jointId);
    return { x: joint.x, y: joint.y };
  }, id);

const holdOf = (id) =>
  page.evaluate(
    (linkId) =>
      ng
        .getComponent(document.querySelector('app-new-grid'))
        .mechanismSrv.links.find((l) => l.id === linkId)?.hold ?? null,
    id
  );

const linkOnScreen = (id) =>
  page.evaluate((linkId) => {
    const c = ng.getComponent(document.querySelector('app-new-grid'));
    const link = c.mechanismSrv.links.find((l) => l.id === linkId);
    const [a, b] = link.joints.map((j) =>
      document.querySelector(`#joint_${j.id}`).closest('svg[x]').getBoundingClientRect()
    );
    return {
      x: (a.x + a.width / 2 + b.x + b.width / 2) / 2,
      y: (a.y + a.height / 2 + b.y + b.height / 2) / 2,
    };
  }, id);

const readMenu = () =>
  page.evaluate(() => {
    const card = document.querySelector('#contextMenu');
    if (!card || getComputedStyle(card).display === 'none') return null;
    return {
      subtitle: card.querySelector('.cm-header__subtitle')?.textContent?.trim() ?? null,
      rows: [...card.querySelectorAll('.cm-row')].map((one) => ({
        label: one.querySelector('.cm-row__label')?.textContent?.trim() ?? '',
        slot:
          one.querySelector('.cm-row__reason')?.textContent?.trim() ??
          one.querySelector('.cm-row__hint')?.textContent?.trim() ??
          (one.querySelector('.cm-row__check') ? 'check' : ''),
        off: one.classList.contains('cm-row--off'),
      })),
    };
  });

const clickRow = async (label) => {
  await page.locator('#contextMenu .cm-row__label', { hasText: label }).first().click();
  await page.waitForTimeout(300);
};

const dist = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);

const dragBy = async (from, dx, dy, during, steps = 12) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step++) {
    await page.mouse.move(from.x + (dx * step) / steps, from.y + (dy * step) / steps);
    await page.waitForTimeout(15);
    if (during && step === Math.floor(steps / 2)) await during();
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
};

await page.goto(`${BASE}/?${FOUR_BAR}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await waitForReady(page);
await page.waitForTimeout(400);

// --- The menu offers both holds, carrying the value each would hold ----------

const abOn = await linkOnScreen('AB');
await page.mouse.click(abOn.x, abOn.y, { button: 'right' });
await page.waitForTimeout(350);
let menu = await readMenu();
const lengthRow = menu?.rows.find((r) => r.label === 'Fixed Length');
const angleRow = menu?.rows.find((r) => r.label === 'Fixed Angle');
record('the link menu offers Fixed Length and Fixed Angle', !!lengthRow && !!angleRow, menu?.rows);
record(
  'each row names the value it would hold',
  /\d/.test(lengthRow?.slot ?? '') && /\d/.test(angleRow?.slot ?? ''),
  { lengthRow, angleRow }
);

// Before the lock: the hover pill's place and the hairline around it.
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
await page.mouse.click(abOn.x, abOn.y);
await page.waitForTimeout(300);
await page.hover('[data-hold-field="length"]');
await page.waitForTimeout(300);
const pillCenter = await page.evaluate(() => {
  const r = document.querySelector('.hoverDimension .dimensionPill rect').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.move(700, 500);
await page.waitForTimeout(200);
await page.mouse.click(abOn.x, abOn.y, { button: 'right' });
await page.waitForTimeout(350);

await clickRow('Fixed Length');
record('Fixed Length holds the bar', (await holdOf('AB')) === 'length');
record(
  "the hover pill sat exactly where the lock's chip now sits",
  await page.evaluate((pill) => {
    const r = document.querySelector('[data-hold-chip="AB"] rect').getBoundingClientRect();
    return (
      Math.abs(r.left + r.width / 2 - pill.x) < 1 && Math.abs(r.top + r.height / 2 - pill.y) < 1
    );
  }, pillCenter),
  pillCenter
);
await page.mouse.click(abOn.x, abOn.y);
await page.waitForTimeout(300);
await page.hover('[data-hold-field="length"]');
await page.waitForTimeout(300);
record(
  'no point of the hairline falls inside the chip',
  await page.evaluate(() => {
    const chip = document.querySelector('[data-hold-chip="AB"] rect').getBoundingClientRect();
    const inside = (p) =>
      p.x > chip.left && p.x < chip.right && p.y > chip.top && p.y < chip.bottom;
    for (const path of document.querySelectorAll('.hoverDimension .hairline path')) {
      const total = path.getTotalLength();
      const ctm = path.getScreenCTM();
      for (let k = 0; k <= 60; k++) {
        const at = path.getPointAtLength((total * k) / 60);
        const p = new DOMPoint(at.x, at.y).matrixTransform(ctm);
        if (inside(p)) return false;
      }
    }
    return true;
  })
);
await page.mouse.move(700, 500);
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/01-length-held.png` });

record(
  'a chip with the padlock and the length rides the bar',
  await page.evaluate(() => {
    const chip = document.querySelector('[data-hold-chip="AB"]');
    return !!chip && /\d/.test(chip.textContent) && !!chip.querySelector('.canvasPillGlyph');
  })
);
record(
  'the status strip names the hold',
  await page.evaluate(() => /Link AB: fixed length/.test(document.body.innerText))
);

// --- The panel: Link Length is held and read-only, Link Angle typeable -----

record(
  'the Link Length field says Fixed on its padlock and stays typeable; the angle does not',
  await page.evaluate(() => {
    const length = document.querySelector('[data-hold-field="length"]');
    const angle = document.querySelector('[data-hold-field="angle"]');
    return (
      !!length &&
      !length.readOnly &&
      !!angle &&
      !/Fixed/.test(document.querySelector('[data-hold-toggle="angle"]').textContent) &&
      /Fixed/.test(document.querySelector('[data-hold-toggle="length"]').textContent)
    );
  })
);

// --- Hovering the field draws the hairline dimension on the canvas ---------

await page.hover('[data-hold-field="angle"]');
await page.waitForTimeout(300);
record(
  'hovering Link Angle draws the angle dimension as a hairline with a pill',
  await page.evaluate(() => {
    const dims = document.querySelectorAll('.hoverDimension');
    return dims.length === 1 && !!dims[0].querySelector('.dimensionPill rect');
  })
);
await page.hover('[data-hold-field="length"]');
await page.waitForTimeout(300);
record(
  'hovering the locked Link Length draws only the hairline: the chip is its label',
  await page.evaluate(() => {
    const dims = document.querySelectorAll('.hoverDimension');
    return (
      dims.length === 1 &&
      !dims[0].querySelector('.dimensionPill') &&
      !!document.querySelector('[data-hold-chip="AB"]')
    );
  })
);
await page.screenshot({ path: `${OUT}/02-angle-dimension.png` });
await page.mouse.move(700, 500);
await page.waitForTimeout(200);

// --- A ground pin is not a Lock: dragging B swings A along (#261) ----------

const aGrounded = await jointModel('A');
const bGrounded = await jointModel('B');
await dragBy(await jointOnScreen('B'), 120, 40);
const aSwung = await jointModel('A');
const bSwung = await jointModel('B');
record(
  'dragging B with A only grounded moves A and keeps AB at its held length',
  dist(aGrounded, aSwung) > 0.05 &&
    Math.abs(dist(aSwung, bSwung) - dist(aGrounded, bGrounded)) < 1e-3,
  { aGrounded, aSwung, bSwung }
);
await page.keyboard.press('Control+z');
await page.waitForTimeout(400);
record('undo puts A back', dist(await jointModel('A'), aGrounded) < 1e-6);

// --- With A locked, dragging B rides the arc about it, with the guide drawn --

const toggleLockOn = (id) =>
  inAngular(
    page,
    (id) => {
      const c = ng.getComponent(document.querySelector('app-new-grid'));
      c.mechanismSrv.toggleLock(c.mechanismSrv.joints.find((j) => j.id === id));
    },
    id
  );
await toggleLockOn('A');
await page.waitForTimeout(200);
const a = await jointModel('A');
const bBefore = await jointModel('B');
const radius = dist(a, bBefore);
const film = filmstrip(page, OUT);
let guideSeen = false;
await dragBy(await jointOnScreen('B'), 120, 40, async () => {
  guideSeen = await page.evaluate(() => !!document.querySelector('.holdGuide'));
  await film.shot('mid-drag');
});
const bAfter = await jointModel('B');
record('dragging B keeps AB at its held length', Math.abs(dist(a, bAfter) - radius) < 1e-3, {
  radius,
  after: dist(a, bAfter),
});
record('B actually moved along the arc', dist(bBefore, bAfter) > 0.05, { bBefore, bAfter });
record('the amber arc guide is drawn while dragging', guideSeen);
record('A did not move', (await jointModel('A')).x === a.x && (await jointModel('A')).y === a.y);
await page.screenshot({ path: `${OUT}/03-after-arc-drag.png` });
await toggleLockOn('A');
await page.waitForTimeout(200);

// --- Holding the angle as well holds both (#309) ----------------------------

// The drag left joint B selected, and moved the bar; the padlocks belong to
// the link's panel, so select the bar where it now is.
const abNow = await linkOnScreen('AB');
await page.mouse.click(abNow.x, abNow.y);
await page.waitForTimeout(300);
await page.click('[data-hold-toggle="angle"]');
await page.waitForTimeout(300);
record('the padlock on the angle adds it to the length', (await holdOf('AB')) === 'both');
record(
  'both padlocks read Fixed, and the bar wears a chip for each',
  await page.evaluate(() => {
    const pressed = ['length', 'angle'].every(
      (which) =>
        document.querySelector(`[data-hold-toggle="${which}"]`)?.getAttribute('aria-pressed') ===
        'true'
    );
    const chips = [...document.querySelectorAll('[data-hold-chip="AB"]')].map((chip) =>
      chip.getAttribute('data-hold-value')
    );
    return pressed && chips.sort().join() === 'angle,length';
  })
);
record(
  'the fixed angle field still shows its number, signed as the chip and the menu sign it',
  await page.evaluate(() => {
    const field = document.querySelector('[data-hold-field="angle"]').value;
    const chip =
      document
        .querySelector('[data-hold-chip="AB"][data-hold-value="angle"]')
        ?.textContent?.trim() ?? '';
    return /-?\d/.test(field) && field.replace(/\s+/g, '') === chip.replace(/\s+/g, '');
  })
);
record(
  'no message: nothing was moved or released',
  await page.evaluate(
    () =>
      ![...document.querySelectorAll('.notificationAction')].some((b) =>
        /instead/.test(b.textContent)
      )
  )
);
record(
  'the status strip says the bar holds both',
  await page.evaluate(() => /fixed length and angle/.test(document.body.textContent))
);
await page.screenshot({ path: `${OUT}/04-hold-both.png` });

// Ground is a tiebreaker, not a lock: with AB holding both, B has no freedom
// while A stays put, so A gives way and the whole crank moves with the hand.
const [aBoth, bBoth] = [await jointModel('A'), await jointModel('B')];
await dragBy(await jointOnScreen('B'), 60, -40, async () => {
  await film.shot('both-held-ground-yields');
});
const [aCarried, bCarried] = [await jointModel('A'), await jointModel('B')];
record(
  'dragging B on a crank holding both carries the ground pin A along',
  dist(bBoth, bCarried) > 0.05 &&
    Math.abs(aCarried.x - aBoth.x - (bCarried.x - bBoth.x)) < 1e-3 &&
    Math.abs(aCarried.y - aBoth.y - (bCarried.y - bBoth.y)) < 1e-3,
  { aBoth, aCarried, bBoth, bCarried }
);
record(
  'and nothing was refused',
  await page.evaluate(() => {
    const c = ng.getComponent(document.querySelector('app-new-grid'));
    return !c.notify.live.some((n) => n.id === 'hold.joint') && !c.holdRing;
  })
);
await page.screenshot({ path: `${OUT}/04b-both-held-ground-yields.png` });
await page.keyboard.press('Control+z');
await page.waitForTimeout(400);
record('undo puts the crank back', dist(await jointModel('A'), aBoth) < 1e-2);
// The drag selected B; the padlocks below are the bar's.
const abBack = await linkOnScreen('AB');
await page.mouse.click(abBack.x, abBack.y);
await page.waitForTimeout(300);
await page.click('[data-hold-toggle="angle"]');
await page.waitForTimeout(300);
record('releasing the angle leaves the length held', (await holdOf('AB')) === 'length');

// --- A bar holding both slides sideways: it is not a Lock (#309) ------------

const bcFirst = await linkOnScreen('BC');
await page.mouse.click(bcFirst.x, bcFirst.y, { button: 'right' });
await page.waitForTimeout(350);
await clickRow('Fixed Length');
const bcAgain = await linkOnScreen('BC');
await page.mouse.click(bcAgain.x, bcAgain.y, { button: 'right' });
await page.waitForTimeout(350);
await clickRow('Fixed Angle');
record('the menu rows hold both on BC', (await holdOf('BC')) === 'both');
const [b0, c0] = [await jointModel('B'), await jointModel('C')];
await dragBy(await jointOnScreen('B'), -60, -30, async () => {
  await film.shot('both-held-slide');
});
const [b1, c1] = [await jointModel('B'), await jointModel('C')];
const angleOf = (p, q) => Math.atan2(q.y - p.y, q.x - p.x);
record(
  'dragging B carries C along: BC keeps its length and its angle',
  dist(b0, b1) > 0.05 &&
    Math.abs(dist(b1, c1) - dist(b0, c0)) < 1e-3 &&
    Math.abs(angleOf(b1, c1) - angleOf(b0, c0)) < 1e-3,
  { b0, b1, c0, c1 }
);
record(
  'and C moved exactly as B did, so the bar slid rather than turned',
  Math.abs(c1.x - c0.x - (b1.x - b0.x)) < 1e-3 && Math.abs(c1.y - c0.y - (b1.y - b0.y)) < 1e-3
);
await page.screenshot({ path: `${OUT}/05-both-held-slid.png` });
await inAngular(page, () => {
  const c = ng.getComponent(document.querySelector('app-new-grid'));
  c.mechanismSrv.releaseHolds([c.mechanismSrv.links.find((l) => l.id === 'BC')]);
});
await page.waitForTimeout(200);

// --- Two holds on one joint, with nowhere to go ----------------------------

const bcOn = await linkOnScreen('BC');
await page.mouse.click(bcOn.x, bcOn.y, { button: 'right' });
await page.waitForTimeout(350);
await clickRow('Fixed Length');
// Lock C and A so both far ends are fixed: B is then between two held lengths
// from two fixed points, a rigid triangle. A ground pin alone would give.
await toggleLockOn('C');
await toggleLockOn('A');
await page.waitForTimeout(200);
const bHeld = await jointModel('B');
let ringSeen = false;
await dragBy(await jointOnScreen('B'), 80, -50, async () => {
  ringSeen = await page.evaluate(() => !!document.querySelector('.holdRefused'));
});
const bStill = await jointModel('B');
record('a joint the holds fully determine does not move', dist(bHeld, bStill) < 1e-6, {
  bHeld,
  bStill,
});
record(
  'the refusal says Held by both, and offers Release all',
  await page.evaluate(() => {
    const c = ng.getComponent(document.querySelector('app-new-grid'));
    const one = c.notify.live.find((n) => n.id === 'hold.joint');
    return (
      !!one &&
      /^Held by fixed length AB and fixed length BC/.test(one.text) &&
      one.actions.some((action) => action.label === 'Release all')
    );
  })
);
await page.screenshot({ path: `${OUT}/05-refused.png` });

// --- The joint menu says what confines it ----------------------------------

await page.keyboard.press('Escape');
const bOn = await jointOnScreen('B');
await page.mouse.click(bOn.x, bOn.y, { button: 'right' });
await page.waitForTimeout(350);
menu = await readMenu();
record(
  'the joint subtitle says it is on fixed bars',
  /on fixed/.test(menu?.subtitle ?? ''),
  menu?.subtitle
);
await page.keyboard.press('Escape');
await page.waitForTimeout(150);

// --- Undo takes the last hold off: the hold rides the URL ------------------

await toggleLockOn('C');
await toggleLockOn('A');
await page.waitForTimeout(200);
record('BC still holds its length before the undo', (await holdOf('BC')) === 'length');
// Five edits since the hold: the locks on C and A, their releases, and the
// hold itself.
for (let step = 0; step < 5; step++) {
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
}
record('undo takes the hold off BC', (await holdOf('BC')) === null, await holdOf('BC'));
record('and AB still holds its length', (await holdOf('AB')) === 'length');

// --- One locked end keeps the padlocks, and a typed length solves about it --

await inAngular(page, () => {
  const c = ng.getComponent(document.querySelector('app-new-grid'));
  c.mechanismSrv.toggleLock(c.mechanismSrv.joints.find((j) => j.id === 'A'));
  c.activeObjService.updateSelectedObj(c.mechanismSrv.links.find((l) => l.id === 'AB'));
});
await page.waitForTimeout(400);
record(
  'a bar with one locked end keeps both padlocks and its fields live',
  await page.evaluate(
    () =>
      document.querySelectorAll('[data-hold-toggle]').length === 2 &&
      !document.querySelector('[data-hold-field="length"]').disabled &&
      !document.querySelector('[data-lock-banner]')
  )
);
const aLocked = await jointModel('A');
const lengthField = page.locator('[data-hold-field="length"]');
await lengthField.click({ clickCount: 3 });
await lengthField.type('3');
await page.keyboard.press('Enter');
await page.waitForTimeout(600);
const aAfterTyping = await jointModel('A');
const bAfterTyping = await jointModel('B');
record(
  'typing a length on it moves the free end and leaves the locked one',
  // Joint positions are model pixels; the field spoke centimeters.
  Math.abs(dist(aAfterTyping, bAfterTyping) / 200 - 3) < 1e-3 &&
    aAfterTyping.x === aLocked.x &&
    aAfterTyping.y === aLocked.y,
  { aLocked, aAfterTyping, bAfterTyping }
);
await inAngular(page, () => {
  const c = ng.getComponent(document.querySelector('app-new-grid'));
  c.mechanismSrv.toggleLock(c.mechanismSrv.joints.find((j) => j.id === 'A'));
});
await page.waitForTimeout(300);

// --- A locked link still takes new parts from its menu ----------------------

await inAngular(page, () => {
  const c = ng.getComponent(document.querySelector('app-new-grid'));
  c.mechanismSrv.toggleLock(c.mechanismSrv.links.find((l) => l.id === 'CD'));
});
await page.waitForTimeout(300);
const cdOn = await linkOnScreen('CD');
await page.mouse.click(cdOn.x, cdOn.y, { button: 'right' });
await page.waitForTimeout(350);
menu = await readMenu();
record(
  "a locked link's Link, Cylinder, Tracer Point and Force rows are all live",
  ['Link', 'Cylinder', 'Tracer Point', 'Force'].every(
    (label) => menu?.rows.find((r) => r.label === label)?.off === false
  ),
  menu?.rows.filter((r) => ['Link', 'Cylinder', 'Tracer Point', 'Force'].includes(r.label))
);
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
await inAngular(page, () => {
  const c = ng.getComponent(document.querySelector('app-new-grid'));
  c.mechanismSrv.toggleLock(c.mechanismSrv.links.find((l) => l.id === 'CD'));
});
await page.waitForTimeout(300);

// --- A cylinder holds the direction it points, and it is the mounts ----------

// A hold on a ram is not a hold on any one of its links: the pair being held is
// the two mounts, and the flag lives on the barrel, which is a two-joint bar in
// its own right whose own joints are inside the part. Both halves failed once:
// the solver was handed the barrel's own ends, and then the mounts were counted
// as joints the solver may never move, so the drag was refused in silence.
await page.goto(`${BASE}/?${CYLINDER_BOOM}`);
await waitForReady(page);
await page.waitForTimeout(600);

await page.locator('.cylinder-rod').click();
await page.waitForTimeout(400);
const padlock = page.locator('[data-hold-toggle="angle"]');
// Two padlocks on a member, holding two different things (decision S5): the
// length is this half of the part, the angle is the whole of it.
record(
  "a cylinder member's panel offers both padlocks",
  (await padlock.count()) === 1 && (await page.locator('[data-hold-toggle="length"]').count()) === 1
);
await padlock.click();
await page.waitForTimeout(600);

const bearing = async () => {
  const [g, c] = [await jointModel('G'), await jointModel('C')];
  return (Math.atan2(c.y - g.y, c.x - g.x) * 180) / Math.PI;
};
const heldAt = await bearing();
const mountBefore = await jointModel('C');
record(
  'and the bar it hands the solver is the two mounts',
  await page.evaluate(() => {
    const c = ng.getComponent(document.querySelector('app-new-grid'));
    const bars = c.mechanismSrv.links.filter((l) => l.hold);
    return bars.length === 1 && bars[0].id === 'GN';
  })
);

// G locked, not just grounded: under the pointer a ground pin gives (#261),
// and the line is only drawn about an end that holds still.
await toggleLockOn('G');
await page.waitForTimeout(200);
const mountOn = await jointOnScreen('C');
await page.mouse.move(mountOn.x, mountOn.y);
await page.mouse.down();
for (let step = 1; step <= 12; step++) {
  await page.mouse.move(mountOn.x + (300 * step) / 12, mountOn.y + (120 * step) / 12);
  await page.waitForTimeout(25);
}
await page.waitForTimeout(250);
const guideDrawn = await page.evaluate(() => !!document.querySelector('.holdGuide'));
await page.mouse.up();
await page.waitForTimeout(500);
const mountAfter = await jointModel('C');
record(
  'the driven mount slides along the held line rather than off it',
  Math.abs((await bearing()) - heldAt) < 1e-3 && dist(mountBefore, mountAfter) > 50,
  { heldAt, now: await bearing(), moved: dist(mountBefore, mountAfter) }
);
record('with the line it may slide on drawn while the hand is on it', guideDrawn);
await toggleLockOn('G');
await page.waitForTimeout(200);

// It rides the URL, which is what makes it survive a share and an undo.
record(
  "the shared string carries the ram's hold",
  (await page.evaluate(() => localStorage.getItem('lastDrawing') ?? '')).includes('HaGN')
);

// --- The chips stay wherever a drag is allowed, and stand down while it plays

// The analysis modes take a drag now, and a hold constrains that drag exactly
// as it does in Edit, so its chip stays up there; it is playback, when the
// held parts move with the mechanism, that stands the chips down.
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(600);
record(
  'the chips stay up in Kinematic Analysis, where a drag is still held',
  await page.evaluate(() => document.querySelectorAll('[data-hold-chip]').length > 0)
);
await page.locator('.playButton').click();
await page.waitForTimeout(500);
record(
  'and stand down while it plays',
  await page.evaluate(() => document.querySelectorAll('[data-hold-chip]').length === 0)
);
await page.locator('.playButton').click();
await page.waitForTimeout(400);

// --- Away from the start, a fixed value is not drawn, and the start won't move

// A fixed value is a number of the design, which is the start pose. Paused a
// little way round, the ram's chip read the bearing it had swung to, so the
// value the reader had fixed seemed to change under them.
record(
  'paused away from its start, the chips stay down',
  await page.evaluate(() => document.querySelectorAll('[data-hold-chip]').length === 0)
);
await page.screenshot({ path: `${OUT}/06-paused-away.png` });

// And promoting this pose would write that bearing in as the fixed one, so
// the row is grayed with the hold named rather than refused after the click.
await page.locator('.startChipCaret').first().click();
await page.waitForTimeout(300);
const moveRow = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.startMenu button')].find((one) =>
    /Set Start Pose Here/.test(one.textContent ?? '')
  );
  return row
    ? {
        off: row.classList.contains('off'),
        disabled: row.getAttribute('aria-disabled'),
        reason: row.querySelector('.startMenuReason')?.textContent?.trim() ?? '',
      }
    : null;
});
record(
  'Set Start Pose Here is grayed, naming the fixed angle',
  moveRow?.off === true && moveRow.disabled === 'true' && moveRow.reason === 'fixed angle GC',
  moveRow
);
await page.screenshot({ path: `${OUT}/07-start-menu-held.png` });
const startBefore = await page.evaluate(() =>
  JSON.stringify(
    ng
      .getComponent(document.querySelector('app-new-grid'))
      .mechanismSrv.mechanisms.map((frames) => frames.joints[0].map((j) => [j.id, j.x, j.y]))
  )
);
// Forced: Playwright reads aria-disabled as not enabled, which is the point.
await page.locator('.startMenu button', { hasText: 'Set Start Pose Here' }).click({ force: true });
await page.waitForTimeout(500);
record(
  'and pressing it anyway leaves the start where it was',
  (await page.evaluate(() =>
    JSON.stringify(
      ng
        .getComponent(document.querySelector('app-new-grid'))
        .mechanismSrv.mechanisms.map((frames) => frames.joints[0].map((j) => [j.id, j.x, j.y]))
    )
  )) === startBefore
);
await page.locator('.startMenu button', { hasText: 'Return to Start' }).click();
await page.waitForTimeout(1500);
record(
  'back at the start, the chips are drawn again',
  await page.evaluate(() => document.querySelectorAll('[data-hold-chip]').length > 0)
);

await contactSheet(`${OUT}/*mid-drag*.png`, `${OUT}/sheet-mid-drag.png`, 2);
await contactSheet(`${OUT}/*both-held-slide*.png`, `${OUT}/sheet-both-held-slide.png`, 4);
await contactSheet(
  `${OUT}/*both-held-ground-yields*.png`,
  `${OUT}/sheet-both-held-ground-yields.png`,
  4
);

// PR 442: A is locked and ungrounded, and AB holds just its angle.
const lockedPivot =
  '2v.Fe,1E8.A,0.1011.0A,A,0mv,0VU,0.0B,B,0e_,E6,0.0C,C,l1,WW,0.4D,D,qD,0Pk,0..ARAB,AB,0,0,0ix,08i,303e9f,A,B,,.ARBC,BC,0,0,31,NJ,26A69A,B,C,,.ARCD,CD,0,0,nd,3P,0d125a,C,D,,...N_.JA,HaAB,PJA~0~-3.1289999999999996,PLAB~2~-2.8754999999999997,PLAB~3~-0.5559999999999998,PLBC~2~0.19349999999999995,PLBC~3~1.4909999999999999,PLCD~3~0.21700000000000003X*2MXPsm';
await page.goto(`${BASE}/?${lockedPivot}`);
await waitForReady(page);
const lockedA = await jointModel('A');
const startB = await jointModel('B');
const lockedBearing = Math.atan2(startB.y - lockedA.y, startB.x - lockedA.x);
const screenA = await jointOnScreen('A');
const screenB = await jointOnScreen('B');
const lockedFilm = filmstrip(page, `${OUT}/locked-pivot`);
await lockedFilm.shot('before');
await page.mouse.move(screenB.x, screenB.y);
await page.mouse.down();
const passes = [];
for (const fraction of [0.5, 1, 1.25, 1.5]) {
  await page.mouse.move(screenB.x, screenB.y + fraction * (screenA.y - screenB.y));
  await page.waitForTimeout(120);
  passes.push(await jointModel('B'));
  await lockedFilm.shot('down');
}
await page.mouse.up();
await lockedFilm.shot('released');
await page.waitForTimeout(350);
await lockedFilm.shot('settled');
passes.push(await jointModel('B'));
record(
  'dragging straight down past locked A stops B short without bouncing',
  (await holdOf('AB')) === 'angle' &&
    dist(lockedA, await jointModel('A')) < 1e-6 &&
    dist(lockedA, passes[1]) > 1 &&
    dist(lockedA, passes[1]) < dist(lockedA, passes[0]) &&
    passes.slice(1).every((point) => dist(point, passes[1]) < 1) &&
    passes.every(
      (point) =>
        Math.abs(Math.atan2(point.y - lockedA.y, point.x - lockedA.x) - lockedBearing) < 1e-5
    ),
  { lockedA, startB, passes }
);
await contactSheet(`${OUT}/locked-pivot/*.png`, `${OUT}/locked-pivot/filmstrip.png`, 3, 0.4);

// With only Fixed Angle, A still follows a drag where needed. B can also
// approach A without collapsing AB. Exercise the start and a posed edit.
for (const posed of [false, true]) {
  await page.goto(`${BASE}/?${FOUR_BAR}`);
  await waitForReady(page);
  await inAngular(page, () => {
    const c = ng.getComponent(document.querySelector('app-new-grid'));
    c.activeObjService.updateSelectedObj(c.mechanismSrv.links.find((l) => l.id === 'AB'));
  });
  await page.locator('[data-hold-toggle="angle"]').click();
  if (posed) {
    await inAngular(page, () => {
      const { mechanismSrv: m } = ng.getComponent(document.querySelector('app-new-grid'));
      m.seekMechanism(0, m.mechanisms[0].cyclePeriod / 6);
    });
    await page.getByRole('button', { name: 'Fit to View', exact: true }).click();
    await page.waitForTimeout(700);
  }

  const a = await jointModel('A');
  const b = await jointModel('B');
  const original = Math.atan2(b.y - a.y, b.x - a.x);
  const chip = page.locator('[data-hold-chip="AB"][data-hold-value="angle"]');
  const fixedLabel = posed ? null : await chip.textContent();
  let aOn = await jointOnScreen('A');
  const bOn = await jointOnScreen('B');
  const dir = `${OUT}/fixed-angle-${posed ? 'paused' : 'start'}`;
  const burst = filmstrip(page, dir);
  await burst.shot('before');
  await page.mouse.move(bOn.x, bOn.y);
  await page.mouse.down();
  for (const fraction of [0.2, 0.5, 0.8]) {
    await page.mouse.move(bOn.x + fraction * (aOn.x - bOn.x), bOn.y + fraction * (aOn.y - bOn.y));
    await page.waitForTimeout(120);
    await burst.shot('approach');
  }
  const pivotAtContact = await jointModel('A');
  aOn = await jointOnScreen('A');
  const samples = [];
  // Going through A in one move can skip the nearby snap target entirely.
  // Keep the pointer down and go out and back more than once.
  const offsets = [0, 0.65, -0.8, 0.65, -0.8, 0];
  for (const offset of offsets) {
    await page.mouse.move(aOn.x + offset * (aOn.x - bOn.x), aOn.y + offset * (aOn.y - bOn.y));
    await page.waitForTimeout(120);
    samples.push({ a: await jointModel('A'), b: await jointModel('B') });
    await burst.shot(offset === 0 ? 'over-pin' : offset > 0 ? 'past-pin' : 'back-out');
  }
  await page.mouse.up();
  await page.waitForTimeout(350);
  await burst.shot('released');
  const bShort = await jointModel('B');
  const angleAfterDrop = posed ? null : await chip.textContent();
  const shortOn = await jointOnScreen('B');
  const aBeforeExtension = await jointModel('A');
  await dragBy(shortOn, bOn.x - shortOn.x + 80, bOn.y - shortOn.y - 35, () =>
    burst.shot('extend-off-axis')
  );
  const bExtended = await jointModel('B');
  const aAfter = await jointModel('A');
  await burst.shot('settled');

  record(
    `Repeated passes over A keep it still and preserve AB's fixed angle (${dir})`,
    samples.every(({ a: pivot, b: at }, index) => {
      const angle = Math.atan2(at.y - pivot.y, at.x - pivot.x);
      const span = dist(pivot, at);
      const atStop = offsets[index] >= 0;
      const shortest = dist(samples[0].a, samples[0].b);
      return (
        dist(pivot, pivotAtContact) < 1 &&
        span > 1 &&
        Math.abs(angle - original) < 1e-5 &&
        (atStop ? Math.abs(span - shortest) < 1 : span > shortest + 1)
      );
    }) &&
      dist(aBeforeExtension, pivotAtContact) < 1 &&
      dist(aBeforeExtension, bShort) < dist(a, b) &&
      angleAfterDrop === fixedLabel,
    { pivotAtContact, samples }
  );
  record(
    `B can be grabbed again, and A still follows an off-axis drag (${dir})`,
    (await holdOf('AB')) === 'angle' &&
      dist(aAfter, aBeforeExtension) > 1 &&
      dist(aAfter, bExtended) > dist(aBeforeExtension, bShort) + 1 &&
      Math.abs(Math.atan2(bExtended.y - aAfter.y, bExtended.x - aAfter.x) - original) < 1e-5 &&
      (posed || (await chip.textContent()) === fixedLabel)
  );
  await contactSheet(`${dir}/*.png`, `${dir}/filmstrip.png`, 3, 0.4);
}
await browser.close();

if (errors.length) console.log('page errors:', errors.slice(0, 5));
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
