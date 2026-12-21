/**
 * A wrapped tooltip is as wide as its longest line.
 *
 * Every tooltip is capped at 280px, and a box whose text wraps used to take the
 * whole cap however short its lines came out, leaving up to 74px of empty
 * bubble down the right-hand side ("Draws this link as a solid disc around
 * its / fixed pin..."). `BLOCKS/tooltip-fit.ts` measures the lines and gives the
 * surface their width. This hovers every tooltip trigger in the panels a
 * reader meets most -- a link, a joint and a force in Edit, a link in
 * Kinematic Analysis -- and checks each wrapped one.
 *
 * - Every tooltip that wraps ends within 3px of its longest line.
 * - None is wider than the 280px cap.
 * - No page errors.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/tooltip-fit.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';
import { inAngular } from './in-angular.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const SLACK_PX = 3;
const CAP_PX = 280;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.addInitScript(() => {
  localStorage.setItem('whatsNewSeen', '2026.09');
  localStorage.setItem('tutorialSeen', '1');
});
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

await page.goto(`${BASE}/?${TEMPLATE_LINKAGES['Punch_Press']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);

/** The tooltip on screen: its text, how many lines, its width, its spare room. */
const measure = () =>
  page.evaluate(() => {
    const surface = document.querySelector('.mdc-tooltip__surface');
    if (!surface) return null;
    const range = document.createRange();
    range.selectNodeContents(surface);
    const lines = [...range.getClientRects()].filter((line) => line.width > 0);
    const scale = surface.getBoundingClientRect().width / surface.offsetWidth;
    const style = getComputedStyle(surface);
    const inner =
      surface.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const longest =
      (Math.max(...lines.map((line) => line.right)) - Math.min(...lines.map((line) => line.left))) /
      scale;
    return {
      text: surface.textContent.trim(),
      lines: new Set(lines.map((line) => Math.round(line.top))).size,
      width: surface.offsetWidth,
      slack: Math.round(inner - longest),
    };
  });

const seen = new Map();
async function hoverEveryTrigger(where) {
  const triggers = page.locator('app-left-tabs .mat-mdc-tooltip-trigger:visible');
  const count = await triggers.count();
  for (let i = 0; i < count; i++) {
    const box = await triggers
      .nth(i)
      .boundingBox()
      .catch(() => null);
    if (!box || box.width < 2) continue;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // Past the 400ms show delay and Material's grow-in.
    await page.waitForTimeout(650);
    const tip = await measure();
    if (tip && !seen.has(tip.text)) seen.set(tip.text, { ...tip, where });
    await page.mouse.move(720, 990);
    await page.waitForTimeout(120);
  }
}

const select = (kind) =>
  inAngular(
    page,
    (kind) => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      const srv = grid.mechanismSrv;
      const list = kind === 'joint' ? srv.joints : kind === 'link' ? srv.links : srv.forces;
      grid.activeObjService.updateSelectedObj(list[0]);
    },
    kind
  );

for (const kind of ['link', 'joint', 'force']) {
  await select(kind);
  await page.waitForTimeout(500);
  await hoverEveryTrigger(`Edit ${kind}`);
}
await page.locator('.tabButton', { hasText: 'Kinematic' }).first().click();
await page.waitForTimeout(800);
await select('link');
await page.waitForTimeout(800);
await hoverEveryTrigger('Kinematic link');

const wrapped = [...seen.values()].filter((tip) => tip.lines > 1);
const loose = wrapped.filter((tip) => tip.slack > SLACK_PX);
const wide = [...seen.values()].filter((tip) => tip.width > CAP_PX);

const results = [
  ['found wrapped tooltips to check', wrapped.length >= 8, wrapped.length],
  [
    `every wrapped tooltip ends within ${SLACK_PX}px of its longest line`,
    loose.length === 0,
    loose,
  ],
  [`none is wider than the ${CAP_PX}px cap`, wide.length === 0, wide],
  ['no page errors', errors.length === 0, errors],
];
for (const [name, ok, detail] of results) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` — ${JSON.stringify(detail)}`}`);
}
await browser.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
