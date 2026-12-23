/**
 * Every tutorial, end to end, with nothing but the card's own help.
 *
 * Opens each lesson from the catalog, then presses Do this step for me and Next until
 * the summary shows. That every lesson can be finished this way is the
 * guarantee Do this step for me makes: whatever step a learner is stuck on, the card
 * can always do it for them. A screenshot of every step lands in
 * `artifacts/tutorial-lessons/`, which is also how the lessons are reviewed.
 *
 *   PMKS_BASE_URL=<origin> node e2e/tutorial-lessons.mjs
 *   PMKS_TUTORIAL_PHONE=1 node e2e/tutorial-lessons.mjs   # touch, 360 × 640
 *   PMKS_TUTORIAL_LESSON=bell-crank node e2e/tutorial-lessons.mjs   # one lesson
 *   PMKS_WRITE_TUTORIAL_THUMBNAILS=1 node e2e/tutorial-lessons.mjs   # refresh assets
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync, writeFileSync } from 'node:fs';
import { chooseLesson } from './tutorial-catalog.mjs';
import { waitForReady } from './app-ready.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const phone = process.env.PMKS_TUTORIAL_PHONE === '1';
const OUT = phone ? 'artifacts/tutorial-phone' : 'artifacts/tutorial-lessons';
const THUMBNAILS = 'src/assets/tutorials';
const writeThumbnails = process.env.PMKS_WRITE_TUTORIAL_THUMBNAILS === '1';
if (phone && writeThumbnails) throw new Error('Refresh tutorial thumbnails in desktop mode.');
mkdirSync(OUT, { recursive: true });

const ALL_LESSONS = [
  'four-bar',
  'slider-crank',
  'slotted-lever',
  'scotch-yoke',
  'cylinder-link',
  'bell-crank',
  'six-bar',
  'kinematic',
  'force',
];
const LESSONS = ALL_LESSONS.filter(
  (id) => !process.env.PMKS_TUTORIAL_LESSON || id === process.env.PMKS_TUTORIAL_LESSON
);

const passed = [];
const failed = [];
const check = (name, pass, extra = '') => {
  (pass ? passed : failed).push(name);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext(
  phone
    ? { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 } }
);
const page = await context.newPage();
if (phone) page.setDefaultTimeout(6000);
const thumbnailPage = writeThumbnails ? await context.newPage() : undefined;
const thumbnails = new Map();
const completed = new Set();
if (thumbnailPage) {
  // A newly added lesson's thumbnail does not exist until this run writes it.
  await page.route('**/assets/tutorials/*.png', (route) => route.fulfill({ status: 204 }));
  await thumbnailPage.setViewportSize({ width: 304, height: 228 });
  await thumbnailPage.setContent(`
    <style>
      body { margin: 0; }
      img { display: block; width: 100vw; height: 100vh; object-fit: contain; }
    </style>
    <img alt="">
  `);
}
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
  if (id === 'four-bar') {
    const topics = page.locator('.lessonCard .panel-header__toggle');
    const counts = await topics.locator('.panel-header__summary').allInnerTexts();
    check(
      'the three topics show how many tutorials are left',
      counts.join(', ') === '3 left, 4 left, 2 left'
    );
    await topics.last().press('Enter');
    check(
      'opening Analysis closes Linkages',
      (await topics.first().getAttribute('aria-expanded')) === 'false' &&
        (await topics.last().getAttribute('aria-expanded')) === 'true'
    );
    await topics.first().press('Enter');
    await page.waitForTimeout(350);
    check(
      'the catalog marks the unfinished Four-Bar as Start Here',
      await page.locator('action-card[data-lesson="four-bar"] .badge').isVisible()
    );
  }
  await chooseLesson(page, id);
  const start = page.getByRole('button', { name: /^(Clear|Replace) and Start$/ });
  if (await start.isVisible({ timeout: 800 }).catch(() => false)) await start.click();
  await card.waitFor({ state: 'visible', timeout: 5000 });
}

async function stepLabel() {
  return (
    (
      await page
        .locator(phone ? '.stepCount [aria-live], .doneCard .stepCount' : '.stepCount')
        .textContent()
    )?.trim() ?? ''
  );
}

/** Press the card's own buttons until the summary shows, a screenshot per step. */
async function walk(id) {
  const seen = new Set();
  for (let press = 0; press < 60; press++) {
    if (await page.locator('.tutorialCard.doneCard').isVisible()) return true;
    if (phone && (await card.locator('button.stepCount[aria-expanded="false"]').count())) {
      if (id === 'four-bar' && (await page.locator('.rowScrubber.tutorialScrub').isVisible())) {
        await page.locator('.statsRow:visible').last().waitFor();
        await page
          .locator('.panel.sheet')
          .evaluate((panel) =>
            Promise.allSettled(panel.getAnimations().map((animation) => animation.finished))
          );
        const last = await page.locator('.statsRow:visible').last().boundingBox();
        const bar = await page.locator('.scrubCard:visible').first().boundingBox();
        check('the last velocity reading clears the playback bar', last.y + last.height <= bar.y);
      }
      await card.locator('button.stepCount').tap();
      await page.waitForTimeout(400);
    }
    const label = await stepLabel();
    if (phone && process.env.PMKS_TUTORIAL_TRACE) {
      console.log(id, label, press);
      await page.screenshot({ path: OUT + '/' + id + '-action-' + press + '.png' });
    }
    if (!seen.has(label)) {
      seen.add(label);
      await page.waitForTimeout(350);
      await page.screenshot({
        path: `${OUT}/${id}-${label.replace(/\W+/g, '-').toLowerCase()}.png`,
      });
    }
    if (id === 'cylinder-link' && label === 'Step 2 of 2' && !seen.has('cylinder still')) {
      seen.add('cylinder still');
      check(
        'the cylinder still contains the canvas barrel, seal, and rod',
        await card.locator('.stepPreview img').evaluate((image) => {
          const svg = new DOMParser().parseFromString(
            decodeURIComponent(image.src.split(',')[1]),
            'image/svg+xml'
          );
          return ['barrel', 'seal', 'rod'].every((member) => {
            const selector = `.cylinder-${member}`;
            const path = document.querySelector(`#sliderHolder ${selector}`);
            return (
              path && svg.querySelector(selector)?.getAttribute('d') === path.getAttribute('d')
            );
          });
        })
      );
    }
    const next = page.locator('.tutorialCard .nextButton button');
    const assist = card.getByRole('button', {
      name: phone ? 'Show me' : 'Do this step for me',
      exact: true,
    });
    if (await next.isVisible()) await (phone ? next.tap() : next.click());
    else if (await assist.isVisible()) {
      const changingLoad = id === 'force' && label.startsWith('Step 4 of ');
      // Edit on a phone has no transport bar. Check the pose itself in both modes.
      const awayFromStart = () =>
        page.evaluate(
          () =>
            !ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.isAtStartPose()
        );
      if (changingLoad)
        check('force: Step 4 begins away from the start pose', await awayFromStart());
      await (phone ? assist.tap() : assist.click());
      if (changingLoad)
        check(
          'force: assisting Step 4 keeps the mechanism away from the start pose',
          await awayFromStart()
        );
    }
    await page.waitForTimeout(500);
  }
  return page.locator('.tutorialCard.doneCard').isVisible();
}

/** Take the last step's still from the real canvas at the finished build's start pose. */
async function captureThumbnail(id) {
  await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    grid.mechanismSrv.setAllPlaying(false);
    grid.mechanismSrv.rewindToStart();
    grid.activeObjService.clearPartSelection();
    grid.settings.isShowID.next(false);
    ng.applyChanges(grid);
  });
  await card.getByRole('button', { name: 'Back', exact: true }).click();
  const still = await card.locator('.stepPreview img').getAttribute('src');
  await thumbnailPage.locator('img').evaluate(async (image, src) => {
    image.src = src;
    await image.decode();
  }, still);
  thumbnails.set(id, await thumbnailPage.screenshot({ omitBackground: true }));
}

for (const id of LESSONS) {
  await openFromCatalog(id);
  const finished = await walk(id);
  if (id === 'scotch-yoke') {
    check(
      'Scotch yoke runs with four visible joints',
      finished && (await page.locator('#jointHolder [id^="joint_"]').count()) === 4
    );
  }
  check(`${id}: Do this step for me and Next reach the summary`, finished, await stepLabel());
  if (finished) {
    await page.screenshot({ path: `${OUT}/${id}-summary.png` });
    check(
      `${id}: the summary lists what was learned`,
      (await page.locator('.tutorialCard .learned li').count()) > 0
    );
    completed.add(id);
    const doors = await card
      .locator('.doors action-card[data-lesson]')
      .evaluateAll((cards) => cards.map((door) => door.dataset.lesson));
    check(
      `${id}: the summary recommends unfinished lessons`,
      doors.length === Math.min(2, ALL_LESSONS.length - completed.size) &&
        doors.every((door) => !completed.has(door))
    );
    if (thumbnailPage) await captureThumbnail(id);
  }
  await page
    .locator('.tutorialCard .closeCard button, .tutorialCard close-button button')
    .first()
    .click()
    .catch(() => {});
}

// The catalog's status and thumbnails are shown together.
await page.locator('[aria-label="Project menu"]').first().click();
await page.locator('#tutorialButton').click();
await page.locator('.lessonCard').waitFor();
check(
  'the catalog marks the finished lessons as completed',
  (await page.locator('.lessonCard .completed').count()) === LESSONS.length
);
if (LESSONS.length === ALL_LESSONS.length) {
  check(
    'each finished topic is marked Completed',
    (await page
      .locator('.lessonCard .panel-header__summary')
      .filter({ hasText: 'Completed' })
      .count()) === 3
  );
}
if (LESSONS.includes('four-bar')) {
  check(
    'Start Here is removed after Four-Bar is complete',
    (await page.locator('action-card[data-lesson="four-bar"] .badge').count()) === 0
  );
}
if (!thumbnailPage) {
  const images = page.locator('.lessonCard img.thumbnail');
  check(
    'every catalog card loads a rendered thumbnail',
    (await images.count()) === ALL_LESSONS.length &&
      (
        await images.evaluateAll((elements) =>
          Promise.all(elements.map((image) => image.decode().then(() => image.naturalWidth > 0)))
        )
      ).every(Boolean)
  );
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${OUT}/catalog.png` });
}
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
// The dev server watches assets. Write only after the walkthrough has finished.
if (thumbnailPage && !failed.length) {
  mkdirSync(THUMBNAILS, { recursive: true });
  for (const [id, png] of thumbnails) writeFileSync(`${THUMBNAILS}/${id}.png`, png);
  console.log(`Wrote ${thumbnails.size} tutorial thumbnails`);
}
console.log(`\n${passed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
