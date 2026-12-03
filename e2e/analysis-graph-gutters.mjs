/**
 * The analysis plots' margins, measured: no dead gutter on the left, and
 * nothing on the axis touching anything else.
 *
 * Left to ApexCharts, a plot lettered "0" to "6" sat 37px in from the card's
 * edge, the axis line ran 3px inside the plot beside the first gridline, and
 * the hover dot at t = 0 grew to 9px once a before-drag curve joined the plot
 * and reached into the tick labels. `plot-gutters.ts` sizes the gutter from the
 * labels themselves. This walks the states where that can go wrong and checks,
 * for every open plot, that:
 *
 *   - the widest tick label starts at the card's text edge, as the unit does,
 *     or inside it by what MIN_LABEL_ROOM (22px) leaves over a narrower one --
 *     the floor that lines up the plots stacked in one panel
 *   - every tick label ends TICK_GAP (9px) short of the axis line
 *   - the axis line is the plot's own left edge, and the t = 0 dot sits on it
 *   - no tick label touches a dot, a time label or the unit; no time label
 *     touches a dot or the "Time (s)" title; nothing leaves the card
 *   - an axis from -10 to 15 is lettered at every gridline, not just its two ends
 *     (Apex re-divides a prime tick count into one interval when left to it)
 *   - a plot's right padding follows its time labels after a drag changes them
 *     (Apex 5.15 otherwise keeps the padding it was built with)
 *
 * Screenshots of every state land in artifacts/analysis-graph-gutters/.
 *
 *   PMKS_BASE_URL=<origin> node e2e/analysis-graph-gutters.mjs
 */
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync } from 'node:fs';
import { waitForReady } from './app-ready.mjs';
import { inAngular } from './in-angular.mjs';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/analysis-graph-gutters';
mkdirSync(OUT, { recursive: true });
const TICK_GAP = 9;

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const browser = await chromium.launch();
let page;
const errors = [];

async function fresh(width = 1440, height = 960) {
  if (page) await page.close();
  page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  page.on('pageerror', (error) => errors.push(String(error)));
}

async function open(name, tab) {
  await page.goto(`${BASE}/?${payloads[name]}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await page.waitForTimeout(600);
  await inAngular(
    page,
    (t) => ng.getComponent(document.querySelector('app-new-grid')).tabService.setTab(t),
    tab
  );
  await page.waitForTimeout(600);
}

async function select(id) {
  await inAngular(
    page,
    (wanted) => {
      const c = ng.getComponent(document.querySelector('app-new-grid'));
      c.activeObjService.updateSelectedObj(
        c.mechanismSrv.joints.find((j) => j.id === wanted) ??
          c.mechanismSrv.links.find((l) => l.id === wanted)
      );
    },
    id
  );
  await page.waitForTimeout(900);
}

// The title's own words: `.graphTitle` also holds the help mark, whose
// ligature is text too.
const sectionTitles = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.graphSection')].map((s) =>
      [...s.querySelector('.graphTitle').childNodes]
        .filter((n) => n.nodeType === 3 || n.classList?.contains('graphTitleText'))
        .map((n) => n.textContent)
        .join('')
        .trim()
    )
  );

/** Open exactly the rows whose titles start with one of `wanted`. */
async function setOpen(wanted) {
  const titles = await sectionTitles();
  for (let i = 0; i < titles.length; i++) {
    const want = wanted.some((w) => titles[i].startsWith(w));
    const section = page.locator('.graphSection').nth(i);
    const isOpen = await section.evaluate((s) => s.classList.contains('open'));
    if (want !== isOpen) {
      await section.locator('.graphHeader').click();
      await page.waitForTimeout(700);
    }
  }
  await page.waitForTimeout(600);
}

async function components() {
  const button = page.locator('.graphSection.open').first().getByText('X & Y Components');
  if (await button.count()) {
    await button.first().click();
    await page.waitForTimeout(900);
  }
}

/** Every open plot's geometry, and every collision among the marks on it. */
const measure = () =>
  page.evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      if (!b.width && !b.height) return null;
      return { l: b.left, r: b.right, t: b.top, b: b.bottom };
    };
    const touch = (a, b, pad = 0) =>
      a && b && a.l < b.r + pad && b.l < a.r + pad && a.t < b.b + pad && b.t < a.b + pad;
    const text = (t) => (t.querySelector('tspan') ?? t).textContent;
    return [...document.querySelectorAll('.graphSection.open app-analysis-apex-chart')].map(
      (host) => {
        const section = host.closest('.graphSection');
        const sb = section.getBoundingClientRect();
        const style = getComputedStyle(section);
        const contentL = sb.left + parseFloat(style.paddingLeft);
        const contentR = sb.right - parseFloat(style.paddingRight);
        const ticks = [...host.querySelectorAll('.apexcharts-yaxis-label')]
          .map((t) => ({ text: text(t), ...box(t) }))
          .filter((t) => t.l !== undefined && t.text);
        const times = [...host.querySelectorAll('.apexcharts-xaxis-label')]
          .map((t) => ({ text: text(t), ...box(t) }))
          .filter((t) => t.l !== undefined && t.text);
        const line = box(host.querySelector('.apexcharts-yaxis line'));
        const plot = box(host.querySelector('.apexcharts-gridlines-horizontal'));
        // A hover marker's box leaves out its 2px white rim; one pixel more
        // each side is the mark as it is seen.
        const grow = (b) => b && { l: b.l - 1, r: b.r + 1, t: b.t - 1, b: b.b + 1 };
        const dots = [
          ...host.querySelectorAll('.apexcharts-point-annotations circle'),
          ...host.querySelectorAll('.apexcharts-series-markers path'),
        ]
          .map((d) => grow(box(d)))
          .filter((d) => d && d.r - d.l > 3);
        const startDots = [...host.querySelectorAll('.apexcharts-point-annotations circle')]
          .map(box)
          .filter(Boolean);
        const title = box(host.querySelector('.apexcharts-xaxis-title-text'));
        const unit = box(section.querySelector('.chartYUnit'));
        const issues = [];
        for (const t of ticks) {
          for (const d of dots) if (touch(t, d, 1)) issues.push(`tick ${t.text} touches a dot`);
          for (const x of times)
            if (touch(t, x, 1)) issues.push(`tick ${t.text} touches ${x.text}`);
          if (touch(t, unit, 1)) issues.push(`tick ${t.text} touches the unit`);
          if (t.l < contentL - 0.5) issues.push(`tick ${t.text} leaves the card`);
        }
        for (const x of times) {
          for (const d of dots) if (touch(x, d, 1)) issues.push(`time ${x.text} touches a dot`);
          if (touch(x, title, 1)) issues.push(`time ${x.text} touches the title`);
          if (x.l < contentL - 0.5 || x.r > contentR + 0.5) issues.push(`time ${x.text} leaves`);
        }
        return {
          issues,
          ticks: ticks.map((t) => t.text),
          times: times.map((x) => x.text),
          gutter: ticks.length ? Math.min(...ticks.map((t) => t.l)) - contentL : null,
          widest: ticks.length ? Math.max(...ticks.map((t) => t.r - t.l)) : 0,
          tickGaps: line ? ticks.map((t) => line.l - t.r) : [],
          lineToPlot: line && plot ? line.l - plot.l : null,
          dotToPlot: plot ? startDots.map((d) => (d.l + d.r) / 2 - plot.l) : [],
          unitGutter: unit ? unit.l - contentL : null,
          rightPad: plot ? contentR - plot.r : null,
        };
      }
    );
  });

/** The least room the tick labels are given: `MIN_LABEL_ROOM` in plot-gutters.ts. */
const MIN_LABEL_ROOM = 22;

const near = (a, b, tolerance = 0.75) => a !== null && Math.abs(a - b) <= tolerance;

/** Check every open plot, and keep a picture of it. */
async function check(name, opts = {}) {
  const target = page.locator('.graphSection.open').first();
  await target.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(150);
  const plots = await measure();
  if (opts.all) {
    const clip = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.graphSection')].map((s) =>
        s.getBoundingClientRect()
      );
      const x = Math.min(...r.map((b) => b.left)) - 8;
      const y = Math.min(...r.map((b) => b.top)) - 8;
      return {
        x,
        y,
        width: Math.max(...r.map((b) => b.right)) - x + 8,
        height: Math.max(...r.map((b) => b.bottom)) - y + 8,
      };
    });
    await page.screenshot({ path: `${OUT}/${name}.png`, clip });
  } else {
    await target.screenshot({ path: `${OUT}/${name}.png` });
  }
  record(`${name}: a plot to measure`, plots.length > 0, plots.length);
  plots.forEach((plot, i) => {
    const which = plots.length > 1 ? `${name} [${i}]` : name;
    record(`${which}: nothing on the axis touches anything`, !plot.issues.length, plot.issues);
    record(
      `${which}: the widest tick starts at the card's edge, or the floor's width in`,
      near(plot.gutter, Math.max(0, MIN_LABEL_ROOM - plot.widest), 1.5),
      plot
    );
    record(`${which}: the unit starts there too`, near(plot.unitGutter, 0, 0.5), plot);
    record(
      `${which}: every tick ends ${TICK_GAP}px short of the axis line`,
      plot.tickGaps.length > 0 && plot.tickGaps.every((gap) => near(gap, TICK_GAP)),
      plot.tickGaps
    );
    record(`${which}: the axis line is the plot's edge`, near(plot.lineToPlot, 0), plot);
    record(
      `${which}: and the t = 0 dots sit on it`,
      plot.dotToPlot.every((x) => near(x, 0)),
      plot.dotToPlot
    );
  });
  return plots;
}

async function hover(fraction) {
  const host = page.locator('.graphSection.open app-analysis-apex-chart').first();
  const g = await host.locator('.apexcharts-gridlines-horizontal').first().boundingBox();
  const x = g.x + Math.max(0.5, Math.min(g.width - 0.5, fraction * g.width));
  await page.mouse.move(x, g.y + g.height / 2);
  await page.waitForTimeout(400);
}

async function scrubTo(fraction) {
  const bar = await page.locator('.rowScrubber').first().boundingBox();
  await page.mouse.click(
    bar.x + Math.min(bar.width - 2, fraction * bar.width),
    bar.y + bar.height / 2
  );
  await page.waitForTimeout(900);
  await page.mouse.move(900, 900);
}

// --- Short positive ticks, and the pointer along them ------------------------
await fresh();
await open('Four_Bar', 2);
await select('C');
await setOpen(['Velocity']);
await check('01-short-ticks');
await hover(0);
await check('02-hover-start');
await hover(0.5);
await check('03-hover-mid');
await hover(1);
await check('04-hover-end');
await page.mouse.move(900, 900);
await scrubTo(0.45);
await check('05-playhead-mid');

// --- Signed ticks, every one of them lettered ---------------------------------
await open('Four_Bar', 2);
await select('C');
await setOpen(['Acceleration']);
await components();
const signed = await check('06-signed-ticks');
record(
  // Every gridline carries its number, not just the two ends. How many lines
  // there are is the axis's own business: the calmer axes step by ten here.
  'an axis from -10 to 15 is lettered at every step',
  signed[0]?.ticks.length >= 3 && signed[0].ticks.every((tick) => tick !== ''),
  signed[0]?.ticks
);
await setOpen(['Position', 'Velocity', 'Acceleration']);
await page.setViewportSize({ width: 1440, height: 1500 });
await page.waitForTimeout(800);
await check('07-all-open', { all: true });
await page.setViewportSize({ width: 1440, height: 960 });

// --- A drag, and the curve from before it -------------------------------------
await open('Four_Bar', 2);
await page.evaluate(() =>
  window.ng.getComponent(document.querySelector('app-new-grid')).svgGrid.scaleToFitLinkage()
);
await page.waitForTimeout(500);
await select('C');
await setOpen(['Velocity']);
const at = await page.evaluate(() => {
  for (const el of document.querySelectorAll('#jointHolder > svg')) {
    if (el.querySelector('[id^="joint_"]')?.id !== 'joint_B') continue;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  return null;
});
await page.mouse.move(at.x, at.y);
await page.mouse.down();
for (let i = 1; i <= 6; i++) {
  await page.mouse.move(at.x + i * 7, at.y - i * 9);
  await page.waitForTimeout(60);
}
await page.mouse.up();
await page.waitForTimeout(1200);
await page.mouse.move(900, 900);
const compared = await check('08-before-drag');
// The drag stretches the cycle from 6 s to 8.4 s: the end label grows, and the
// right padding has to grow with it -- by half the label, not by Apex's stale
// six plus half the label again.
record(
  'the right padding follows the new end label',
  compared[0]?.rightPad !== null && compared[0].rightPad <= 10.5,
  compared[0]
);
await hover(0);
await check('09-before-drag-hover-start');

// --- Wide negative ticks -------------------------------------------------------
await open('Double_Butterfly', 2);
await select('EFG');
await setOpen(['Angular Acceleration']);
await check('10-three-digit-ticks');
await open('Crane_Two_Loads', 3);
await select('GK');
await setOpen(['Force at Joint G']);
await components();
await check('11-five-digit-ticks');
await hover(0);
await check('12-five-digit-hover-start');

// --- A phone -------------------------------------------------------------------
await fresh(390, 844);
await open('Four_Bar', 2);
await select('C');
const handle = page.locator('.sheetHandle');
if (await handle.count()) {
  await handle.first().click();
  await page.waitForTimeout(900);
}
await setOpen(['Velocity']);
const phone = await check('13-phone');
record(
  'a phone plot keeps more than its two end ticks',
  (phone[0]?.ticks.length ?? 0) >= 3,
  phone[0]?.ticks
);
await setOpen(['Acceleration']);
await components();
await check('14-phone-signed');

record('no page errors', errors.length === 0, errors);
await browser.close();
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
