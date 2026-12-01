/**
 * A part's panels keep what the reader folded, across mode switches.
 *
 * Alex's recording on #41: fold a joint's Basic Settings in Edit and its
 * Position graph in Kinematic Analysis, switch modes, and both came back open,
 * because every mode switch mounts a new panel. The machine panel already kept
 * its folds for the session; the part panels now do too.
 *
 * A joint's Edit panel is bands that are always open now, so the Edit fold is a
 * link's Mass Settings, which still folds.
 *
 * - A folded Edit section stays folded after a trip through Kinematic Analysis.
 * - A folded graph stays folded after a trip through Edit.
 * - Selecting another link keeps the same fold.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/panel-folds.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';
import { inAngular } from './in-angular.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
await page.addInitScript(() => {
  localStorage.setItem('whatsNewSeen', '2026.09');
  localStorage.setItem('tutorialSeen', '1');
});
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

await page.goto(`${BASE}/?${TEMPLATE_LINKAGES['4-Bar']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);

const select = (id) =>
  inAngular(
    page,
    (id) => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      const part =
        grid.mechanismSrv.joints.find((one) => one.id === id) ??
        grid.mechanismSrv.links.find((one) => one.id === id);
      grid.activeObjService.updateSelectedObj(part);
    },
    id
  );
const tab = (name) => page.locator('.tabButton', { hasText: name }).click();
const section = (title) =>
  page.locator('app-edit-panel collapsible-subsection', {
    has: page.locator('.panel-header__toggle', { hasText: title }),
  });
/** Whether an Edit section is open, read off its chevron. */
const sectionOpen = (title) =>
  section(title)
    .locator('.panel-header__toggle mat-icon')
    .evaluate((icon) => icon.classList.contains('rotate180'));
const graphToggle = (label) =>
  page
    .locator('app-analysis-graph-section', { hasText: label })
    .locator('button[aria-expanded]')
    .first();
const graphOpen = async (label) =>
  (await graphToggle(label).getAttribute('aria-expanded')) === 'true';

await select('A');
await page.waitForTimeout(400);
const linkA = await inAngular(page, () =>
  ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.links.map((l) => l.id)
);
const [first, second] = linkA;
await select(first);
await page.waitForTimeout(400);
const startOpen = await sectionOpen('Mass Settings');
await section('Mass Settings').locator('.panel-header__toggle').click();
await page.waitForTimeout(300);

await tab('Kinematic');
await page.waitForTimeout(800);
await select('A');
await page.waitForTimeout(400);
const graphStartsOpen = await graphOpen('Velocity');
await graphToggle('Velocity').click();
await page.waitForTimeout(300);

await tab('Edit');
await page.waitForTimeout(800);
await select(first);
await page.waitForTimeout(400);
const massAfterTrip = await sectionOpen('Mass Settings');

await select(second);
await page.waitForTimeout(400);
const massOnSecond = await sectionOpen('Mass Settings');

await tab('Kinematic');
await page.waitForTimeout(800);
await select('A');
await page.waitForTimeout(400);
const graphAfterTrip = await graphOpen('Velocity');

const results = [
  ['Mass Settings starts open, and the Velocity graph too', startOpen && graphStartsOpen],
  ['a folded Edit section stays folded after Kinematic Analysis', massAfterTrip === false],
  ['another link keeps the same fold', massOnSecond === false],
  ['a folded graph stays folded after Edit', graphAfterTrip === false],
  ['nothing threw', errors.length === 0],
];
for (const [what, ok] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
if (results.some(([, ok]) => !ok)) {
  console.log(
    JSON.stringify(
      {
        links: [first, second],
        startOpen,
        graphStartsOpen,
        massAfterTrip,
        massOnSecond,
        graphAfterTrip,
        errors,
      },
      null,
      2
    )
  );
}
await browser.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
