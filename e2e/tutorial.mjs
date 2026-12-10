/**
 * The first tutorial by hand, and the rules every tutorial keeps.
 *
 * The step is read off the drawing, never counted, so every assertion about
 * which step is showing is an assertion about the mechanism underneath. And a
 * tutorial teaches the app as it is: Undo, Delete and dragging always work,
 * and a control the step does not want says why when pointed at.
 *
 *   PMKS_BASE_URL=<origin> node e2e/tutorial.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync } from 'node:fs';
import { waitForReady } from './app-ready.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/tutorial';
mkdirSync(OUT, { recursive: true });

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

await page.goto(BASE, { waitUntil: 'networkidle' });
await waitForReady(page);

const card = page.locator('.tutorialCard');
const stepCount = () => page.locator('.stepCount').innerText();
const settle = () => page.waitForTimeout(400);
const press = (name) => page.locator('app-edit-panel button-block', { hasText: name }).first();

// ---- the offer ----

check('a first visit leaves the tutorial closed', (await card.count()) === 0);
check('the Edit panel offers the tutorial', await page.locator('.offer').isVisible());
await page.getByRole('button', { name: 'Start Tutorial', exact: true }).click();
await card.waitFor();
check('Start Tutorial opens the Four-Bar card on step 1', (await stepCount()) === 'Step 1 of 6');
check(
  'the card draws a picture of the step rather than loading an image',
  (await page.locator('.tutorialCard app-tutorial-preview path.ghost').count()) > 0 &&
    (await page.locator('.tutorialCard img').count()) === 0
);
check(
  'the task names its control with an icon and a word',
  (await page.locator('.tutorialCard .control').first().innerText()).includes('Link')
);
check(
  'Next waits until the step is done',
  (await page.locator('.tutorialCard .nextButton').count()) === 0
);
check(
  'the Link button wears the highlight',
  await press('Link').evaluate((el) => el.classList.contains('tutorial-next'))
);

// ---- a control the step does not want says why ----

const cylinder = press('Cylinder');
check('Cylinder is refused during step 1', await cylinder.locator('button').isDisabled());
await cylinder.hover();
const tip = page.locator('.mat-mdc-tooltip-surface, .mdc-tooltip__surface').last();
await tip.waitFor({ timeout: 3000 }).catch(() => {});
check(
  'the refused Cylinder button gives the tutorial’s reason on hover',
  ((await tip.innerText().catch(() => '')) ?? '').includes('Not part of this tutorial step')
);

// ---- a link by hand, then Undo and Redo move the card with the drawing ----

await press('Link').locator('button').click();
await page.mouse.click(640, 560);
await page.mouse.click(640, 420);
await settle();
check(
  'drawing a link by hand finishes step 1',
  (await page.locator('.tutorialCard .taskList li.done').count()) === 1
);
await page.screenshot({ path: `${OUT}/01-link-drawn.png` });
await page.waitForTimeout(2600);
check('the finished step moves on by itself', (await stepCount()) === 'Step 2 of 6');

await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
await settle();
check('Undo takes the card back to step 1', (await stepCount()) === 'Step 1 of 6');
await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y');
await settle();
check(
  'Redo brings the link back, and the card follows',
  (await page.locator('.tutorialCard .task-list, .tutorialCard .taskList li.done').count()) > 0
);

// ---- Delete is never refused ----

await page.mouse.click(640, 490);
await settle();
const remove = page.locator('app-edit-panel [aria-label^="Delete"]').first();
check('Delete stays live during a tutorial', !(await remove.isDisabled().catch(() => true)));
await remove.click();
await settle();
check('deleting the link takes the card back to step 1', (await stepCount()) === 'Step 1 of 6');
await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
await settle();

// ---- auto-advance can be turned off, and then Next waits ----

await page.locator('.tutorialCard .optionsButton').click();
await page
  .locator('.tutorialCard .cardOptions toggle-block input, .tutorialCard .cardOptions button')
  .first()
  .click();
await settle();
check(
  'turning off Move On Automatically is remembered',
  await page.evaluate(() => localStorage.getItem('tutorialAutoAdvance') === 'false')
);
if ((await stepCount()) === 'Step 1 of 6') {
  await page.waitForTimeout(2600);
  check(
    'with it off, a finished step waits for Next',
    (await stepCount()) === 'Step 1 of 6' &&
      (await page.locator('.tutorialCard .nextButton').isVisible())
  );
  await page.locator('.tutorialCard .nextButton button').click();
}
check('Next moves on', (await stepCount()) === 'Step 2 of 6');

// ---- Show Me How builds the chain, and a drag stays live ----

await page.screenshot({ path: `${OUT}/02-step2.png` });
for (let i = 0; i < 4 && !(await page.locator('.tutorialCard .nextButton').isVisible()); i++) {
  await page.locator('.tutorialCard .showMe').click({ timeout: 4000 });
  await settle();
}
check(
  'Show Me How finishes the chain',
  await page.locator('.tutorialCard .nextButton').isVisible()
);
await page.screenshot({ path: `${OUT}/02-chain.png` });
check(
  'every joint Show Me How placed is in the clear part of the canvas',
  await page.evaluate(() => {
    const card = document.querySelector('#rightPanel')?.getBoundingClientRect();
    const panel = document.querySelector('app-left-tabs .panel')?.getBoundingClientRect();
    return [...document.querySelectorAll('app-new-grid circle[id^="joint_"]')].every((joint) => {
      const box = joint.getBoundingClientRect();
      const x = box.left + box.width / 2;
      return (!card || x < card.left) && (!panel || x > panel.right);
    });
  })
);

// ---- dragging is never refused, whatever the step is about ----

const jointC = page.locator('app-new-grid circle#joint_C');
const before = await jointC.boundingBox();
await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
await page.mouse.down();
await page.mouse.move(before.x + before.width / 2 + 30, before.y + before.height / 2 + 20, {
  steps: 8,
});
await page.mouse.up();
await settle();
const after = await jointC.boundingBox();
check('a joint drags during a step that is not about dragging', Math.abs(after.x - before.x) > 10);

// ---- closing keeps the drawing, and the Edit panel offers to resume ----

await page.locator('.tutorialCard close-button button').click();
await settle();
const resume = page.locator('.resumeCard');
check('closing leaves a resume line in the Edit panel', await resume.isVisible());
check('the resume line names the lesson and step', (await resume.innerText()).includes('Four-Bar'));
await resume.click();
await card.waitFor();
// Step 2 was finished before the card was closed, so the drawing is on step 3.
check('Resume opens the card where the drawing is', (await stepCount()).startsWith('Step 3'));

// ---- Synthesis is the one locked mode, and it says why ----

await page.locator('app-top-bar button[aria-label="Synthesis"]').hover();
await page.waitForTimeout(900);
check(
  'Synthesis says why it waits for the tutorial',
  (
    await page
      .locator('.shortcutTipPanel .tipText')
      .last()
      .innerText()
      .catch(() => '')
  ).includes('Close the tutorial')
);

// ---- a phone ----

await page.setViewportSize({ width: 390, height: 844 });
await settle();
check(
  'the card fits a phone without covering the whole grid',
  await card.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return (
      box.left >= 0 && box.right <= window.innerWidth + 1 && box.height < window.innerHeight * 0.6
    );
  })
);
await page.screenshot({ path: `${OUT}/03-phone.png` });

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\n${passed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
