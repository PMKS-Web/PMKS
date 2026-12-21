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
 *   PMKS_TUTORIAL_LESSON=bell-crank node e2e/tutorial-lessons.mjs   # one lesson
 *   PMKS_WRITE_TUTORIAL_THUMBNAILS=1 node e2e/tutorial-lessons.mjs   # refresh assets
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chooseLesson } from './tutorial-catalog.mjs';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/tutorial-lessons';
const THUMBNAILS = 'src/assets/tutorials';
const SCOTCH_YOKE_FRAMES = `${OUT}/scotch-yoke-frames`;
const writeThumbnails = process.env.PMKS_WRITE_TUTORIAL_THUMBNAILS === '1';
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
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const thumbnailPage = writeThumbnails ? await context.newPage() : undefined;
const thumbnails = new Map();
const completed = new Set();
if (thumbnailPage) {
  // A newly added lesson's thumbnail does not exist until this run writes it.
  await page.route('**/assets/tutorials/*.png', (route) => route.fulfill({ status: 204 }));
  await page.route('**/assets/tutorials/*.webp', (route) => route.fulfill({ status: 204 }));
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
  if (id === 'scotch-yoke' && !writeThumbnails) {
    const lesson = page.locator('action-card[data-lesson="scotch-yoke"]');
    const topic = page.locator('.lessonCard collapsible-subsection').filter({ has: lesson });
    const heading = topic.locator('.panel-header__toggle');
    const preview = filmstrip(page, OUT + '/scotch-yoke-catalog');
    await preview.during(280, 9, 'preview-playing', async () => {
      if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click();
    });
    check(
      'the Scotch Yoke card shows three steps and three minutes',
      /3 steps · About 3 min/.test(await lesson.innerText())
    );
    const image = lesson.locator('img.thumbnail');
    check(
      'the Scotch Yoke card loads its animated WebP',
      await image.evaluate(async (img) => {
        await img.decode();
        return img.currentSrc.endsWith('/scotch-yoke.webp');
      })
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => {
      const still = document.querySelector('action-card[data-lesson="scotch-yoke"] img.thumbnail');
      return still?.currentSrc.endsWith('/scotch-yoke.png') && still.complete;
    });
    check(
      'the Scotch Yoke card shows a still with reduced motion',
      await image.evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth > 0;
      })
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  await chooseLesson(page, id);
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
    const assist = card.getByRole('button', { name: 'Do this step for me', exact: true });
    if (await next.isVisible()) await next.click();
    else if (await assist.isVisible()) {
      const changingLoad = id === 'force' && label === 'Step 4 of 6';
      const stop = page.locator('.stopButton');
      if (changingLoad)
        check('force: Step 4 begins away from the start pose', await stop.isEnabled());
      await assist.click();
      if (changingLoad)
        check(
          'force: assisting Step 4 keeps the mechanism away from the start pose',
          await stop.isEnabled()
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
  if (id === 'scotch-yoke') {
    await captureScotchYokeFrames();
    return;
  }
  const still = await card.locator('.stepPreview img').getAttribute('src');
  thumbnails.set(id, await rasterizeThumbnail(still));
}

async function rasterizeThumbnail(still) {
  await thumbnailPage.locator('img').evaluate(async (image, src) => {
    image.src = src;
    await image.decode();
  }, still);
  return thumbnailPage.screenshot({ omitBackground: true });
}

/** Render one solved cycle in a fixed frame, using the lesson's finished drawing. */
async function captureScotchYokeFrames() {
  const count = 36;
  mkdirSync(SCOTCH_YOKE_FRAMES, { recursive: true });
  const frames = [];
  for (let frame = 0; frame < count; frame++) {
    frames.push(
      await page.evaluate((fraction) => {
        const grid = ng.getComponent(document.querySelector('app-new-grid'));
        const mechanism = grid.mechanismSrv;
        const preview = ng.getComponent(document.querySelector('app-tutorial-preview.stepPreview'));
        mechanism.seekMechanism(0, mechanism.mechanisms[0].cyclePeriod * fraction);
        ng.applyChanges(grid);
        const { still, viewBox } = preview.stepPicture(preview.lesson(), preview.step());
        return { still, bounds: viewBox.split(' ').map(Number) };
      }, frame / count)
    );
  }
  const left = Math.min(...frames.map(({ bounds }) => bounds[0]));
  const top = Math.min(...frames.map(({ bounds }) => bounds[1]));
  const right = Math.max(...frames.map(({ bounds }) => bounds[0] + bounds[2]));
  const bottom = Math.max(...frames.map(({ bounds }) => bounds[1] + bounds[3]));
  const viewBox = `${left} ${top} ${right - left} ${bottom - top}`;
  for (const [index, { still }] of frames.entries()) {
    const data = decodeURIComponent(still.slice(still.indexOf(',') + 1));
    const framed = data.replace(/viewBox="[^"]+"/, `viewBox="${viewBox}"`);
    const png = await rasterizeThumbnail(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(framed)}`
    );
    writeFileSync(`${SCOTCH_YOKE_FRAMES}/${String(index).padStart(2, '0')}.png`, png);
    if (index === 0) thumbnails.set('scotch-yoke', png);
  }
}

function encodeScotchYoke() {
  const script = `
from pathlib import Path
from PIL import Image
import sys
directory = Path(sys.argv[1])
frames = [Image.open(directory / f'{i:02}.png').convert('RGBA') for i in range(36)]
frames[0].save(sys.argv[2], save_all=True, append_images=frames[1:],
               duration=100, loop=1, lossless=True)
`;
  execFileSync(
    process.platform === 'win32' ? 'python' : 'python3',
    ['-c', script, SCOTCH_YOKE_FRAMES, `${THUMBNAILS}/scotch-yoke.webp`],
    { stdio: 'inherit' }
  );
}

for (const id of LESSONS) {
  await openFromCatalog(id);
  const finished = await walk(id);
  if (id === 'scotch-yoke') {
    check(
      'Scotch yoke runs with four visible joints',
      finished && (await page.locator('#jointHolder [id^="joint_"]').count()) === 4
    );
    check(
      'Scotch Yoke assistance draws AB as a disc about A',
      await page.evaluate(() => {
        const grid = ng.getComponent(document.querySelector('app-new-grid'));
        return grid.mechanismSrv.links.find((link) => link.id === 'AB')?.discCenter()?.id === 'A';
      })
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
  if (thumbnails.has('scotch-yoke')) encodeScotchYoke();
  for (const [id, png] of thumbnails) writeFileSync(`${THUMBNAILS}/${id}.png`, png);
  console.log(`Wrote ${thumbnails.size} tutorial thumbnails`);
}
console.log(`\n${passed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
