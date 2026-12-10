/**
 * Every tutorial, end to end, with nothing but the card's own help.
 *
 * Opens each lesson from the catalog, then presses Show Me How and Next until
 * the summary shows. That every lesson can be finished this way is the
 * guarantee Show Me How makes: whatever step a learner is stuck on, the card
 * can always do it for them. A screenshot of every step lands in
 * `artifacts/tutorial-lessons/`, which is also how the lessons are reviewed.
 *
 *   PMKS_BASE_URL=<origin> node e2e/tutorial-lessons.mjs
 *   PMKS_TUTORIAL_LESSON=bell-crank node e2e/tutorial-lessons.mjs   # one lesson
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync } from 'node:fs';
import { waitForReady } from './app-ready.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/tutorial-lessons';
mkdirSync(OUT, { recursive: true });

const LESSONS = [
  'four-bar',
  'slider-crank',
  'slotted-lever',
  'scotch-yoke',
  'cylinder-link',
  'bell-crank',
  'six-bar',
  'kinematic',
  'force',
].filter((id) => !process.env.PMKS_TUTORIAL_LESSON || id === process.env.PMKS_TUTORIAL_LESSON);

const passed = [];
const failed = [];
const check = (name, pass, extra = '') => {
  (pass ? passed : failed).push(name);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
if (process.env.PMKS_TUTORIAL_TRACE)
  page.on(
    'console',
    async (m) =>
      m.type() === 'error' &&
      console.log(
        'ERROR AT',
        await page
          .locator('.stepCount')
          .textContent()
          .catch(() => '?'),
        m.text().slice(0, 120)
      )
  );

await page.goto(BASE, { waitUntil: 'networkidle' });
await waitForReady(page);

const card = page.locator('.tutorialCard');

/** The catalog, through the project menu, the way a learner reaches it. */
async function openFromCatalog(id) {
  await page.locator('[aria-label="Project menu"]').first().click();
  await page.locator('#tutorialButton').click();
  await page.locator(`action-card[data-lesson="${id}"] button`).click();
  const start = page.getByRole('button', { name: /^(Clear|Replace) and Start$/ });
  if (await start.isVisible({ timeout: 800 }).catch(() => false)) await start.click();
  await card.waitFor({ state: 'visible', timeout: 5000 });
}

async function stepLabel() {
  return (await page.locator('.stepCount').textContent())?.trim() ?? '';
}

/** Press the card's own buttons until the summary shows, a screenshot per step. */
async function walk(id) {
  const seen = new Set();
  for (let press = 0; press < 60; press++) {
    if (await page.locator('.tutorialCard.doneCard').isVisible()) return true;
    const label = await stepLabel();
    if (!seen.has(label)) {
      seen.add(label);
      await page.waitForTimeout(350);
      await page.screenshot({
        path: `${OUT}/${id}-${label.replace(/\W+/g, '-').toLowerCase()}.png`,
      });
    }
    const next = page.locator('.tutorialCard .nextButton button');
    const showMe = page.locator('.tutorialCard .showMe');
    if (await next.isVisible()) await next.click();
    else if (await showMe.isVisible()) await showMe.click();
    await page.waitForTimeout(500);
  }
  return page.locator('.tutorialCard.doneCard').isVisible();
}

for (const id of LESSONS) {
  await openFromCatalog(id);
  const finished = await walk(id);
  check(`${id}: Show Me How and Next reach the summary`, finished, await stepLabel());
  if (finished) {
    await page.screenshot({ path: `${OUT}/${id}-summary.png` });
    check(
      `${id}: the summary lists what was learned`,
      (await page.locator('.tutorialCard .learned li').count()) > 0
    );
  }
  await page
    .locator('.tutorialCard .closeCard button, .tutorialCard close-button button')
    .first()
    .click()
    .catch(() => {});
}

// The catalog marks every finished lesson, and draws each one rather than loading a picture.
await page.locator('[aria-label="Project menu"]').first().click();
await page.locator('#tutorialButton').click();
await page.locator('.lessonCard').waitFor();
await page.screenshot({ path: `${OUT}/catalog.png` });
check(
  'the catalog marks the finished lessons as completed',
  (await page.locator('.lessonCard .completed').count()) === LESSONS.length
);
check(
  'every catalog card draws its build',
  (await page.locator('.lessonCard app-tutorial-preview path').count()) > LESSONS.length * 3
);
check('no tutorial image is requested', !errors.some((e) => e.includes('assets/tutorial')));
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\n${passed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
