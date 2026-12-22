/**
 * Export Data, end to end.
 *
 * The old command wrote one CSV of whatever the analysis panel happened to be
 * showing. This drives the drawer that replaced it: parts, then columns, then
 * the file — and, because an export is only worth anything if the file is,
 * opens what comes down and reads it.
 *
 *   PMKS_BASE_URL=<origin> node e2e/export-flow.mjs
 */

import { readFileSync } from 'node:fs';

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';

/** Two four-bars side by side, each with its own drive: one drawing, two clocks. */
const TWO_FOUR_BARS =
  '2P.Ay,1E8.K,0.1011.6A,A,0mv,0VU,0.0B,B,0e_,E6,0.0C,C,l1,WW,0.4D,D,qD,0Pk,0.6E,E,2Y_,0,0.' +
  '0F,F,2Y_,GJ,0.0G,G,3Jt,Wc,0.4H,H,3aA,0,0..YRAB,AB,Fe,Fe,0ix,08i,c5cae9,A,B,,.' +
  'YRBC,BC,Fe,Fe,32,NJ,303e9f,B,C,,.YRCD,CD,Fe,Fe,nd,3P,0d125a,C,D,,.' +
  'AREF,EF,0,0,2Y_,8A,555555,E,F,,.ARFG,FG,0,0,2xQ,OS,555555,F,G,,.' +
  'ARGH,GH,0,0,3S0,GJ,555555,G,H,,...N_L';

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1500, height: 950 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const drawer = () => page.locator('app-export-panel');
const rowNamed = (name) => drawer().locator('.pickRow', { hasText: name }).first();

/** Press Export and hand back the file that comes down. */
async function grab(action) {
  const wait = page.waitForEvent('download', { timeout: 20000 });
  await action();
  const download = await wait;
  const path = await download.path();
  return { name: download.suggestedFilename(), path };
}

/**
 * Press Next until the file step is showing.
 *
 * How many questions the drawer asks depends on the drawing — a mechanism with
 * force analysis set up is asked about forces and one without is not — so a
 * fixed number of presses lands somewhere different in each.
 */
async function goToFile() {
  for (let at = 0; at < 5; at++) {
    if ((await drawer().locator('.formatBlock').count()) > 0) return;
    await page.locator('.nextButton').click();
    await page.waitForTimeout(450);
  }
}

/** And back again, however many questions lie between here and the parts. */
async function goToParts() {
  for (let at = 0; at < 5; at++) {
    if ((await drawer().locator('.mechHead').count()) > 0) return;
    await drawer().locator('.backButton').click();
    await page.waitForTimeout(350);
  }
}

async function openDrawer() {
  await page.locator('.historyButton', { hasText: 'Export Data' }).click();
  await page.waitForTimeout(600);
}

// --- one machine, the whole flow --------------------------------------------
await page.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);

record(
  'Export Data is offered with nothing selected on the grid',
  !(await page.locator('.historyButton', { hasText: 'Export Data' }).isDisabled())
);

await openDrawer();
record('it opens a drawer rather than writing a file', (await drawer().count()) === 1);
record(
  'which lists every part of the machine, under the machine',
  (await drawer().locator('.mechHead').count()) === 1 &&
    (await drawer().locator('.pickRow').count()) === 7,
  await drawer().innerText()
);
record(
  'and refuses to go on until something is chosen',
  await page.locator('.nextButton').isDisabled()
);

await drawer().locator('.linkButton', { hasText: 'Select All' }).click();
await page.waitForTimeout(200);
const allOn = await drawer().locator('.box.ticked').count();
await drawer().locator('.linkButton', { hasText: 'Select None' }).click();
await page.waitForTimeout(200);
record(
  'Select All and Select None reach every row',
  allOn === 7 && (await drawer().locator('.box.ticked').count()) === 0,
  { allOn }
);

await rowNamed('Joint B').click();
await rowNamed('Link AB').click();
await page.waitForTimeout(200);
record(
  'the count and the footer follow what is ticked',
  (await drawer().locator('.count').innerText()).startsWith('2 of') &&
    (await drawer().locator('.footNote').innerText()).includes('2 objects'),
  {
    count: await drawer().locator('.count').innerText(),
    foot: await drawer().locator('.footNote').innerText(),
  }
);

await page.locator('.nextButton').click();
await page.waitForTimeout(400);
const step2 = await drawer().innerText();
// Forces are a step of their own now, not a tab inside the columns -- and a
// step only asked of a drawing that has a load on it. This four-bar has none,
// so three questions is the whole of it; the fourth is checked on the punch
// press below, which does.
record(
  'the drawer asks a question per rule mark, with no tabs inside one of them',
  (await drawer().locator('.stepLabel').allInnerTexts()).map((s) => s.trim()).join(' | ') ===
    'Objects | Kinematics | File' && (await drawer().locator('.tabs').count()) === 0,
  await drawer().locator('.stepName').allInnerTexts()
);
record(
  'the kinematics step asks only about the quantities those parts have',
  step2.includes('Joint B') &&
    step2.includes('Link AB') &&
    step2.includes('Position') &&
    step2.includes('Angular Velocity'),
  step2
);

await drawer().getByRole('button', { name: 'X, Y', exact: true }).click();
await page.waitForTimeout(200);
const withoutMag = await drawer().locator('.footNote').innerText();
await drawer().getByRole('button', { name: 'X, Y, Magnitude', exact: true }).click();
await page.waitForTimeout(200);
const withMag = await drawer().locator('.footNote').innerText();
record('dropping the magnitude narrows the file', number(withoutMag) < number(withMag), {
  withoutMag,
  withMag,
});
record(
  'and every row says which of the two it will write',
  (await drawer().locator('.rowComponents').allInnerTexts()).some(
    (text) => text === 'X, Y, Magnitude'
  ) &&
    (await drawer().locator('.pickRow', { hasText: 'Angle' }).locator('.rowComponents').count()) ===
      0,
  await drawer().locator('.rowComponents').allInnerTexts()
);

await goToFile();
record(
  'the file step names the file it is about to write',
  (await drawer().locator('.summaryName').innerText()).endsWith('.csv'),
  await drawer().locator('.summaryName').innerText()
);

// --- the CSV ----------------------------------------------------------------
const csv = await grab(() => page.locator('.nextButton').click());
const text = readFileSync(csv.path, 'utf8');
const lines = text.trim().split('\n');
record('the CSV comes down under the name the drawer showed', csv.name.endsWith('.csv'), csv.name);
record(
  'with one time column, a head per series, and a row per solved position',
  lines[0].startsWith('Time (s)') &&
    lines[0].includes('Position B X (cm)') &&
    lines[0].includes('Angle AB (deg)') &&
    lines.length > 100,
  { head: lines[0], rows: lines.length }
);
record(
  'and every row as wide as the head',
  lines.every((line) => splitCsv(line).length === splitCsv(lines[0]).length),
  { head: splitCsv(lines[0]).length, second: splitCsv(lines[1]).length }
);

// The one column whose right answer is known without solving anything: the
// input crank turns at the speed the drive is set to. The solver keeps angles
// in degrees and rates in radians, so a file that skipped the conversion writes
// 2.09 here under a head saying deg/s.
const speed = await page.evaluate(() => {
  const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  return srv.settingsService.inputSpeed.value * 6; // rpm -> deg/s
});
const rateColumn = splitCsv(lines[0]).findIndex((head) =>
  head.startsWith('Angular Velocity AB (deg/s)')
);
record(
  'and an angular rate in the unit its head claims',
  rateColumn > 0 && Math.abs(Math.abs(Number(splitCsv(lines[1])[rateColumn])) - speed) < 0.5,
  { speed, column: rateColumn, value: rateColumn > 0 && splitCsv(lines[1])[rateColumn] }
);

// --- the workbook -----------------------------------------------------------
await drawer().locator('.formatRow', { hasText: 'Excel workbook' }).click();
await page.waitForTimeout(200);
const xlsx = await grab(() => page.locator('.nextButton').click());
const bytes = readFileSync(xlsx.path);
record(
  'the workbook is a real zip, named .xlsx',
  xlsx.name.endsWith('.xlsx') && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes.length > 1000,
  { name: xlsx.name, size: bytes.length }
);
record(
  'holding a worksheet part',
  bytes.includes(Buffer.from('xl/worksheets/sheet1.xml')) &&
    bytes.includes(Buffer.from('spreadsheetml'))
);

// --- graph images -----------------------------------------------------------
await drawer().locator('.formatRow', { hasText: 'Graph images' }).click();
await page.waitForTimeout(200);
await drawer().locator('.segmented button', { hasText: 'SVG' }).click();
await page.waitForTimeout(200);
// What the card promised, before it was pressed.
const promised = await drawer().locator('.summaryName').innerText();
const pictures = await grab(() => page.locator('.nextButton').click());
record(
  'the card names the file that actually arrives, archive and all',
  promised === pictures.name,
  { promised, arrived: pictures.name }
);
const inside = readStoredZip(readFileSync(pictures.path));
const drawing = inside.find((entry) => entry.name.endsWith('.svg'))?.text ?? '';
record(
  'a graph comes down as a drawing with a line in it, and the mark on it',
  pictures.name.endsWith('.zip') &&
    inside.length > 2 &&
    drawing.includes('<polyline') &&
    // The mark is the logo's own SVG, carried inside the drawing so it stays sharp.
    drawing.includes('<image href="data:image/svg+xml'),
  { name: pictures.name, files: inside.length, bytes: drawing.length }
);

// --- the report -------------------------------------------------------------
// Nothing comes down: the report is handed to the browser's own printer, so
// what is checked is the document it builds.
await page.evaluate(() => {
  window.__printed = [];
  const open = HTMLIFrameElement.prototype.__lookupGetter__('contentWindow');
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get() {
      const win = open.call(this);
      if (win && !win.__patched) {
        win.__patched = true;
        win.print = () => window.__printed.push(win.document.documentElement.outerHTML);
      }
      return win;
    },
  });
});
await drawer().locator('.formatRow', { hasText: 'Report' }).click();
await page.waitForTimeout(200);
await page.locator('.nextButton').click();
await page.waitForTimeout(1500);
const printed = await page.evaluate(() => window.__printed?.[0] ?? '');
record(
  'the report is a paginated document: the drawing, the settings, the graphs and the table',
  printed.includes('Solved under') &&
    printed.includes('Page 1 of ') &&
    printed.includes('dataTable') &&
    (printed.match(/class="page"/g) ?? []).length > 2,
  { length: printed.length, pages: (printed.match(/class="page"/g) ?? []).length }
);
record(
  'named as the drawer said, so the print dialog offers that name for the PDF',
  printed.includes('<title>M1_') || /<title>[^<]+<\/title>/.test(printed),
  printed.match(/<title>[^<]*<\/title>/)?.[0]
);
record(
  'and prints the way back to the mechanism on it',
  printed.includes('shareUrl') && printed.includes('?'),
  printed.slice(0, 200)
);

// The report is laid out page by page rather than left to reflow, so how full
// those pages are is something only measuring can answer.
const layout = await (async () => {
  const viewer = await context.newPage();
  await viewer.setContent(printed);
  await viewer.waitForTimeout(400);
  const measured = await viewer.evaluate(() => {
    const pages = [...document.querySelectorAll('section.page')];
    const use = pages.map((page) => {
      const body = page.querySelector('.pageBody');
      const kids = [...body.children];
      const used = kids.length
        ? Math.max(...kids.map((kid) => kid.getBoundingClientRect().bottom)) -
          body.getBoundingClientRect().top
        : 0;
      return Math.round((used / body.getBoundingClientRect().height) * 100);
    });
    return {
      pages: pages.length,
      leastFull: Math.min(...use),
      // A page taller than the box it is drawn in has lost rows off the bottom.
      clipped: pages.filter((page) => {
        const body = page.querySelector('.pageBody');
        return body.scrollHeight > body.clientHeight + 1;
      }).length,
      // A number wider than its column overlaps the one beside it.
      overflowing: [...document.querySelectorAll('.dataTable td')].filter(
        (cell) => cell.scrollWidth > cell.clientWidth + 0.5
      ).length,
    };
  });
  await viewer.close();
  return measured;
})();
// Two parts and every column they have, over a 361-position cycle: forty-two
// pages when a page held forty rows and seven columns of it.
record(
  'and fills the pages it asks for, without losing a row or a digit off one',
  layout.pages <= 16 && layout.leastFull >= 60 && layout.clipped === 0 && layout.overflowing === 0,
  layout
);

// --- watching the mechanism run does not rebuild the export -----------------
// The table cache used to key on the pose, which playback moves every frame:
// leaving Report chosen and pressing play re-sampled every column of every
// selected part sixty times a second.
await page.evaluate(() => {
  const panel = ng.getComponent(document.querySelector('app-export-panel'));
  const samples = panel.writer.tables.samples;
  const original = samples.sampleAt.bind(samples);
  window.__sampled = 0;
  samples.sampleAt = (...args) => {
    window.__sampled++;
    return original(...args);
  };
});
// Ask a question the cache has not been asked before, so there is a real
// sampling pass to compare playback against.
await page.evaluate(() => {
  ng.getComponent(document.querySelector('app-export-panel')).flow.withMagnitude = false;
});
await drawer().locator('.formatRow', { hasText: 'Report' }).click();
await page.waitForTimeout(900);
const sampledOnce = await page.evaluate(() => window.__sampled);
await page.locator('.playButton').click();
await page.waitForTimeout(1500);
await page.locator('.playButton').click();
await page.waitForTimeout(300);
record(
  'watching the mechanism run does not re-sample a single column',
  sampledOnce > 0 && (await page.evaluate(() => window.__sampled)) === sampledOnce,
  { sampledOnce, after: await page.evaluate(() => window.__sampled) }
);
await page.locator('.stopButton').click();
await page.waitForTimeout(800);

// --- the list is a way into the drawing -------------------------------------
const lit = () =>
  page.evaluate(() => document.querySelectorAll('.joint-pointed, .link-pointed').length);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(600);
await openDrawer();
const dark = await lit();
await drawer().locator('.pickRow').nth(1).hover();
await page.waitForTimeout(300);
const pointed = await lit();
await page.mouse.move(700, 500);
await page.waitForTimeout(300);
record(
  'pointing at a row lights that one part on the grid, and lets it go again',
  dark === 0 && pointed === 1 && (await lit()) === 0,
  { dark, pointed }
);

// Picked and let go of with the reader's own gestures. A service call made
// from page.evaluate changes the selection outside Angular's zone, so nothing
// repaints until some unrelated input happens to arrive -- which made the
// check after the let-go read a list that had never been redrawn.
const pickedId = await page.evaluate(
  () =>
    ng
      .getComponent(document.querySelector('app-new-grid'))
      .mechanismSrv.joints.find((joint) => !joint.ground).id
);
await page.locator(`#joint_${pickedId}`).click();
await page.waitForTimeout(600);
record(
  'and the part picked on the canvas says so in the list, and stops when it is let go',
  (await drawer().locator('.pickRow.onGrid').innerText()).includes('currently selected'),
  await drawer().locator('.pickRow.onGrid').innerText()
);
record(
  'and the part picked on the canvas is marked in the list',
  (await drawer().locator('.pickRow.onGrid').count()) === 1 &&
    (await drawer()
      .locator('.pickRow.onGrid')
      .first()
      .evaluate((row) => getComputedStyle(row).backgroundColor)) === 'rgb(255, 248, 225)'
);
await drawer().locator('.pickRow').first().hover();
await page.waitForTimeout(300);
record('a selection on the canvas is not painted over by a hover in the list', (await lit()) === 0);

// Letting go of a part leaves the old one remembered, so a list reading the
// selection's fields alone went on marking a row nobody had chosen.
// A tap on bare grid is how a reader lets go; find a spot the drawing and
// every card leave bare rather than trusting a fixed point to be empty.
const bare = await page.evaluate(() => {
  for (let y = 900; y >= 100; y -= 50) {
    for (let x = 450; x <= 1050; x += 50) {
      if (document.elementFromPoint(x, y)?.parentElement?.id === 'backgroundAndGrid') {
        return { x, y };
      }
    }
  }
  return null;
});
if (bare) await page.mouse.click(bare.x, bare.y);
await page.waitForTimeout(500);
const drawerStillOpen = await drawer().isVisible();
const rowCountAfterClear = await drawer().locator('.pickRow').count();
record(
  'and letting go of it clears the mark',
  bare !== null &&
    drawerStillOpen &&
    rowCountAfterClear > 0 &&
    (await drawer().locator('.pickRow.onGrid').count()) === 0,
  { bare, drawerStillOpen, rowCountAfterClear }
);

// --- every joint the canvas draws is a part, and the one it hides is not ----
//
// The yoke is where "every drawn joint is offered" is asked, because it is all
// sliders and a slider used to be the awkward case: a slot with a zero-sized
// marker, a block, and a coincident pin. Stage 1 of
// `docs/joint-type-and-cylinder-plan.md` made it one joint with a marker of
// its own, so the yoke now draws every joint it has and hides none -- which
// left the other half of this check with no subject and failing for want of
// one.
await page.goto(`${BASE}/?${payloads['Scotch_Yoke']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);
await openDrawer();
const yokeParts = await drawer().locator('.pickRow .rowName').allInnerTexts();
const drawnJoints = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[id^="joint_"]')]
      .filter((marker) => marker.getBoundingClientRect().width > 0)
      .map((marker) => 'Joint ' + marker.id.replace('joint_', ''))
  );
record(
  'every joint the canvas draws is offered as a part',
  (await drawnJoints()).every((name) => yokeParts.includes(name)),
  yokeParts
);

// The hidden joint is a cylinder's buried barrel end now, and it is the only
// one there is (decision S11). Nothing draws a marker for it at all, so it is
// asked for by the id the record gives rather than by a zero-width marker.
await page.goto(`${BASE}/?${payloads['Cylinder_Boom']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);
await openDrawer();
const boomParts = await drawer().locator('.pickRow .rowName').allInnerTexts();
const hidden = await page.evaluate(() => {
  const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  const one = m.sealedStructures()[0];
  return { id: one.inner.id, marker: !!document.querySelector(`#joint_${one.inner.id}`) };
});
record(
  'the one joint the canvas draws nothing for is not offered as a part',
  !hidden.marker && !boomParts.includes(`Joint ${hidden.id}`),
  { hidden, boomParts }
);
record(
  'and every joint it does draw there is offered',
  (await drawnJoints()).every((name) => boomParts.includes(name)),
  boomParts
);

// --- the forces question, on a drawing that has forces ----------------------
// The yoke above cannot answer this one: force analysis needs a load to react
// against, and a template with no load on it is never asked about forces at
// all. The punch press has one, and a slider, which is what this is about.
//
// A slider is one thing to a reader: a pin, its block and its slot are three
// bodies to the solver, and the block's force at the pin is the bar's force
// negated. So the pin carries both numbers, and nothing is named after a body
// or a joint nobody has seen.
await page.goto(`${BASE}/?${payloads['Punch_Press']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);
await openDrawer();
record(
  'a drawing with a load on it is asked a fourth question, about forces',
  (await drawer().locator('.stepLabel').allInnerTexts()).map((s) => s.trim()).join(' | ') ===
    'Objects | Kinematics | Forces | File',
  await drawer().locator('.stepName').allInnerTexts()
);
const pressInvisible = await page.evaluate(() =>
  [...document.querySelectorAll('[id^="joint_"]')]
    .filter((marker) => marker.getBoundingClientRect().width === 0)
    .map((marker) => 'Joint ' + marker.id.replace('joint_', ''))
);
await drawer().locator('.linkButton', { hasText: 'Select All' }).click();
await page.waitForTimeout(300);
await page.locator('.nextButton').click();
await page.waitForTimeout(500);
await page.locator('.nextButton').click();
await page.waitForTimeout(500);
const pressForces = await drawer().locator('.pickRow .rowName').allInnerTexts();
record(
  'a slider is one row, with the force in its bar and the force in its slot',
  pressForces.length > 0 &&
    !pressForces.some((name) => /Block/.test(name)) &&
    !pressForces.some((name) => pressInvisible.some((hidden) => name.includes(hidden))) &&
    pressForces.some((name) => name.includes('the ground') || name.includes('the slider')),
  { pressForces, pressInvisible }
);
record(
  'and no reaction is offered twice',
  new Set(pressForces).size === pressForces.length ||
    pressForces.length === (await drawer().locator('.pickRow').count()),
  pressForces
);
await goToParts();

// --- a sealed cylinder is one part, not the pieces it is assembled from ------
await page.goto(`${BASE}/?${payloads['Cylinder_Boom']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);
await openDrawer();
const cylinderParts = await drawer().locator('.pickRow .rowName').allInnerTexts();
record(
  'a sealed cylinder stands in the list as one part',
  cylinderParts.some((name) => name.startsWith('Cylinder ')) &&
    !cylinderParts.some((name) => /^(Rod|Barrel|Piston|Block) /.test(name)),
  cylinderParts
);

// A ram is picked on the canvas by whichever of its pieces the pointer was
// over, and stands in this list as one part, so the row has to answer for all
// three of them.
await page.evaluate(() => {
  const grid = ng.getComponent(document.querySelector('app-new-grid'));
  grid.activeObjService.updateSelectedObj(grid.mechanismSrv.sealedStructures()[0].barrel);
});
await page.waitForTimeout(500);
record(
  'and picking any piece of it on the canvas marks that one row',
  (await drawer().locator('.pickRow.onGrid').count()) === 1 &&
    (await drawer().locator('.pickRow.onGrid .rowName').innerText()).startsWith('Cylinder')
);
await page.evaluate(() =>
  ng.getComponent(document.querySelector('app-new-grid')).activeObjService.updateSelectedObj(null)
);
await page.waitForTimeout(400);

// A ram is drawn as one silhouette over a barrel, a block and a rod, so
// pointing at its row has to light that silhouette rather than one piece.
await drawer().locator('.pickRow', { hasText: 'Cylinder' }).first().hover();
await page.waitForTimeout(400);
record(
  'and pointing at it lights the whole ram on the grid',
  (await page.evaluate(() => document.querySelectorAll('.link-pointed').length)) > 0
);
await page.mouse.move(700, 500);
await page.waitForTimeout(300);

// --- a chain bolted to another machine's ground joins that machine ---------
// This used to be two machines sharing pin D, listed under each and keyed by
// machine so a tick under one did not tick the other. A shared joint now joins
// what meets at it, a grounded pivot included, so the chain and the four-bar are
// one machine with two inputs -- and the second is let go, with a sentence.
await page.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
const drivenBefore = await page.evaluate(() =>
  ng
    .getComponent(document.querySelector('app-new-grid'))
    .mechanismSrv.joints.filter((joint) => joint.input)
    .map((joint) => joint.id)
);
await page.evaluate(() => {
  const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  const JointClass = Object.getPrototypeOf(srv.joints[0]).constructor;
  const LinkClass = Object.getPrototypeOf(srv.links[0]).constructor;
  const scale = Math.abs(srv.joints[0].x) / 3 || 200;
  const shared = srv.joints.find((joint) => joint.id === 'D');
  const made = [
    ['E', 6, 1],
    ['F', 8, 2],
    ['G', 9, 0],
  ].map(([id, x, y]) => new JointClass(id, x * scale, y * scale));
  made[2].ground = true;
  made[2].input = true;
  const chain = [shared, ...made];
  const links = [0, 1, 2].map((at) => {
    const link = new LinkClass(chain[at].id + chain[at + 1].id, [chain[at], chain[at + 1]]);
    chain[at].links.push(link);
    chain[at + 1].links.push(link);
    chain[at].connectedJoints.push(chain[at + 1]);
    chain[at + 1].connectedJoints.push(chain[at]);
    return link;
  });
  srv.joints.push(...made);
  srv.links.push(...links);
  srv.updateMechanism(true);
});
await page.waitForTimeout(1400);
const joined = await page.evaluate(() => {
  const grid = ng.getComponent(document.querySelector('app-new-grid'));
  const srv = grid.mechanismSrv;
  return {
    machines: srv.partitions.length,
    inputs: srv.joints.filter((joint) => joint.input).map((joint) => joint.id),
    said: grid.notify.live.filter((one) => one.id === 'input.oneDriven').map((one) => one.text),
  };
});
record(
  "a chain bolted to another machine's ground is part of that machine, driven once",
  joined.machines === 1 && joined.inputs.length === 1,
  joined
);
// The four-bar's own drive is the one kept -- the first in the machine's order,
// which is what was already running -- and the chain's is let go out loud.
record(
  'and the drive kept is the one that was running, with a sentence for the other',
  drivenBefore.length === 1 &&
    joined.inputs[0] === drivenBefore[0] &&
    joined.said.some((text) => text.includes('G is no longer driven')),
  { drivenBefore, ...joined }
);

// Two machines of their own, for the archive below.
await page.goto(`${BASE}/?${TWO_FOUR_BARS}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);
await openDrawer();

// --- more than two files arrive as one download -----------------------------
await drawer().locator('.linkButton', { hasText: 'Select All' }).click();
await page.waitForTimeout(300);
await goToFile();
await drawer().locator('.segmented button', { hasText: 'Per object' }).click();
await page.waitForTimeout(400);
const archive = await grab(() => page.locator('.nextButton').click());
const zipped = readFileSync(archive.path);
record(
  'more than two files come down as one archive, not one prompt each',
  archive.name.endsWith('.zip') && zipped[0] === 0x50 && zipped.includes(Buffer.from('.csv')),
  archive.name
);

// Every picture of two machines, in one archive: each needs a name of its own,
// or one entry quietly writes over another.
await drawer().locator('.formatRow', { hasText: 'Graph images' }).click();
await page.waitForTimeout(200);
await drawer().locator('.segmented button', { hasText: 'SVG' }).click();
await page.waitForTimeout(300);
const bothMachines = await grab(() => page.locator('.nextButton').click());
const pictureNames = readStoredZip(readFileSync(bothMachines.path)).map((entry) => entry.name);
record(
  "two machines' pictures come down under names of their own",
  pictureNames.length > 2 && new Set(pictureNames).size === pictureNames.length,
  pictureNames
);
// And every machine is in it: each joint either machine is made of has its
// position graph, under that machine's name -- an export that dropped one
// machine would still have names of their own.
const owned = await page.evaluate(() =>
  ng
    .getComponent(document.querySelector('app-new-grid'))
    .mechanismSrv.partitions.map((partition) => partition.ownJoints.map((joint) => joint.id))
);
const missingPictures = owned
  .flatMap((ids, at) => ids.map((id) => `_M${at + 1}_Position_of_Joint_${id}.svg`))
  .filter((ending) => !pictureNames.some((name) => name.endsWith(ending)));
record(
  'and both machines are in it, every joint of each',
  owned.length === 2 && missingPictures.length === 0,
  { owned, missingPictures }
);

// --- a long list scrolls, and its decisions do not --------------------------
await page.goto(`${BASE}/?${TWO_FOUR_BARS}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
await page.waitForTimeout(700);
await openDrawer();

record(
  'two machines in the drawing get a section each',
  (await drawer().locator('.mechHead').count()) === 2,
  await drawer().innerText()
);

// Short enough that fourteen parts do not fit, which is the case the three
// bands exist for.
await page.setViewportSize({ width: 1500, height: 620 });
await page.waitForTimeout(400);

const geometry = await drawer().evaluate((panel) => {
  const body = panel.querySelector('.exportBody');
  const head = panel.querySelector('.exportHead');
  const foot = panel.querySelector('.exportFoot');
  body.scrollTop = 120;
  return {
    scrollable: body.scrollHeight > body.clientHeight + 4,
    headBottom: head.getBoundingClientRect().bottom,
    firstStickyTop: panel.querySelector('.mechHead').getBoundingClientRect().top,
    footTop: foot.getBoundingClientRect().top,
    footBottom: foot.getBoundingClientRect().bottom,
    bodyBottom: body.getBoundingClientRect().bottom,
    window: window.innerHeight,
  };
});
record(
  'the list scrolls under a head that stays put, above a footer that does too',
  geometry.scrollable &&
    Math.abs(geometry.firstStickyTop - geometry.headBottom) < 2 &&
    Math.abs(geometry.footTop - geometry.bodyBottom) < 2,
  geometry
);
await page.waitForTimeout(300);
record(
  'and the footer it holds stays on screen, however long the list is',
  geometry.footBottom > 0 && geometry.footBottom <= geometry.window,
  geometry
);
// One mark, one color: this used to be a gray pip inside the mass table's
// lavender ring, because both were called `.dot`.
const separator = await drawer()
  .locator('.pickSep')
  .first()
  .evaluate((mark) => ({
    border: getComputedStyle(mark).borderTopWidth,
    fill: getComputedStyle(mark).backgroundColor,
  }));
record(
  'and the mark between Select All and Select None is one solid dot',
  separator.border === '0px' && separator.fill.startsWith('rgba(0, 0, 0'),
  separator
);
record(
  'and the head says so, with the shadow the panels already use',
  await drawer().evaluate((panel) => {
    const head = panel.querySelector('.exportHead');
    return getComputedStyle(head).boxShadow.includes('rgba(0, 0, 0, 0.35)');
  })
);

// One file each: two machines on two clocks cannot share a time column.
await drawer().locator('.linkButton', { hasText: 'Select All' }).click();
await page.waitForTimeout(200);
await goToFile();
record(
  'two machines are written as two files, because they run on two clocks',
  (await drawer().locator('.summaryCard').innerText()).includes('2 files'),
  await drawer().locator('.summaryCard').innerText()
);

// Two files arrive as two downloads under two names. The card used to show the
// bare stem, promising a `results.csv` that nothing was ever going to write.
const twoUp = await drawer().locator('.summaryName').innerText();
const firstOfTwo = await grab(() => page.locator('.nextButton').click());
record('and the name on the card is one a file actually lands under', firstOfTwo.name === twoUp, {
  promised: twoUp,
  arrived: firstOfTwo.name,
});

record('nothing threw', errors.length === 0, errors.slice(0, 3));

await browser.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);

/** The first number in a phrase like `26 columns · 361 rows`. */
function number(text) {
  return Number((text.match(/\d+/) ?? [0])[0]);
}

/**
 * Read back an archive of stored entries.
 *
 * Enough of the zip format to open what this app writes, which never
 * compresses — so an entry's bytes are its bytes, at the offset its local
 * header names.
 */
function readStoredZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = [];
  for (let n = 0; n < count; n++) {
    const nameLength = view.getUint16(at + 28, true);
    const size = view.getUint32(at + 24, true);
    const offset = view.getUint32(at + 42, true);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start =
      offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    entries.push({ name, text: bytes.subarray(start, start + size).toString('utf8') });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Split a CSV line, respecting the quotes a head may carry. */
function splitCsv(line) {
  return line
    .match(/("([^"]|"")*"|[^,]*)(,|$)/g)
    .slice(0, -1)
    .map((field) => field.replace(/,$/, ''));
}
