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
import { contactSheet, filmstrip } from './filmstrip.mjs';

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
const preview = card.locator('.stepPreview');
const still = preview.locator('img');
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
  'the card shows the step guide over a self-contained canvas still',
  (await preview.locator('path.ghost').count()) > 0 &&
    (await still.getAttribute('src'))?.startsWith('data:image/svg+xml;') &&
    (await still.evaluate((img) => img.decode().then(() => img.naturalWidth > 0)))
);
check(
  'the task names its control with an icon and a word',
  (await page.locator('.tutorialCard .control').first().innerText()).includes('Link')
);
const back = card.getByRole('button', { name: 'Back to All Tutorials' });
await back.hover();
check(
  'the standard back link underlines its label only',
  await back.evaluate(
    (button) =>
      getComputedStyle(button).textDecorationLine === 'none' &&
      getComputedStyle(button.querySelector('.backLinkLabel')).textDecorationLine === 'underline'
  )
);
const assist = card.getByRole('button', { name: 'Do this step for me' });
check(
  'the assist is a text button without an outline',
  await assist.evaluate((button) => parseFloat(getComputedStyle(button).borderTopWidth) === 0)
);
check(
  'the task mark aligns with the first line and the control icon aligns with its label',
  await card
    .locator('.taskList li')
    .first()
    .evaluate((row) => {
      const instruction = row.querySelector('.taskText').firstChild;
      const range = document.createRange();
      range.setStart(instruction, instruction.textContent.search(/\S/));
      range.setEnd(instruction, range.startOffset + 1);
      const center = (rect) => rect.top + rect.height / 2;
      const mark = row.querySelector('.taskMark').getBoundingClientRect();
      const label = row.querySelector('.control span').getBoundingClientRect();
      const icon = row.querySelector('.control mat-icon').getBoundingClientRect();
      return (
        Math.abs(center(mark) - center(range.getBoundingClientRect())) < 2 &&
        Math.abs(center(icon) - center(label)) < 1
      );
    })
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
const emptyStill = await still.getAttribute('src');
await page.mouse.click(640, 420);
await settle();
check(
  'the preview waits for the next step after an edit',
  (await still.getAttribute('src')) === emptyStill
);
check(
  'drawing a link by hand finishes step 1',
  (await page.locator('.tutorialCard .taskList li.done').count()) === 1
);
await page.screenshot({ path: `${OUT}/01-link-drawn.png` });
await page.waitForTimeout(2600);
check('the finished step moves on by itself', (await stepCount()) === 'Step 2 of 6');
check('the next step captures a new still', (await still.getAttribute('src')) !== emptyStill);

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
const options = card.locator('.cardOptions');
await page.waitForTimeout(2200);
check('opening options pauses automatic advancement', (await stepCount()) === 'Step 1 of 6');
const optionSwitch = options.getByRole('switch', { name: 'Move On Automatically' });
check(
  'Move On Automatically is the only tutorial switch',
  (await options.getByRole('switch').count()) === 1
);
const optionSpacing = await options
  .locator('.label')
  .first()
  .evaluate(
    (label) =>
      label.parentElement.querySelector('mat-slide-toggle').getBoundingClientRect().left -
      label.getBoundingClientRect().right
  );
check('the auto-advance switch sits next to its label and help', optionSpacing < 44);
await options.locator('.label-help').first().hover();
const optionTip = page.locator('.mdc-tooltip__surface', { hasText: 'Go to the next step shortly' });
check(
  'auto-advance explains itself on hover',
  await optionTip.waitFor({ timeout: 3000 }).then(
    () => true,
    () => false
  )
);
await page.screenshot({ path: `${OUT}/02-options.png` });
const tipBox = await optionTip.boundingBox();
check(
  'the help text stays above the toggle and Restart Tutorial',
  tipBox &&
    tipBox.y + tipBox.height <= (await options.locator('toggle-block').first().boundingBox()).y
);
await optionSwitch.click();
await settle();
check(
  'turning off Move On Automatically is remembered',
  await page.evaluate(() => localStorage.getItem('tutorialAutoAdvance') === 'false')
);
check('changing auto-advance keeps the options open', await options.isVisible());
await page.locator('.tutorialCard .optionsButton').click();
check('the sliders button closes the options', !(await options.isVisible()));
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

// ---- Each press builds one link in the chain ----

await page.screenshot({ path: `${OUT}/02-step2.png` });
const assisted = filmstrip(page, OUT + '/assisted-checklist');
await assisted.during(125, 14, 'chain', async () => {
  await assist.click();
  await card.locator('.taskList li.done').first().waitFor();
  await page.waitForTimeout(1250);
  check(
    'one click checks the first item and waits for another click',
    (await card.locator('.taskList li.done').count()) === 1 &&
      (await assist.isEnabled()) &&
      !(await card.locator('.nextButton').isVisible())
  );
  await assist.click();
  await card.locator('.nextButton').waitFor();
});
check(
  'the second assist finishes the chain',
  (await card.locator('.taskList li.done').count()) === 2
);
await page.screenshot({ path: `${OUT}/02-chain.png` });
check(
  'every joint the assist placed is in the clear part of the canvas',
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
const beforeDrag = await preview.innerHTML();
const film = filmstrip(page, `${OUT}/frozen-preview`);
await film.shot('before');
await film.during(45, 9, 'drag', async () => {
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(
      before.x + before.width / 2 + (i * 30) / 8,
      before.y + before.height / 2 + (i * 20) / 8
    );
    await page.waitForTimeout(36);
  }
  await page.mouse.up();
  await settle();
});
await film.shot('settled');
const after = await jointC.boundingBox();
check('a joint drags during a step that is not about dragging', Math.abs(after.x - before.x) > 10);

check('dragging leaves the entire preview frozen', (await preview.innerHTML()) === beforeDrag);
await film.during(35, 7, 'advance', () => card.getByRole('button', { name: 'Next' }).click());
check('advancing after a drag updates the still', (await preview.innerHTML()) !== beforeDrag);
await contactSheet(`${OUT}/frozen-preview/*.png`, `${OUT}/frozen-preview.png`, 4, 0.45);

// ---- closing keeps the drawing, and Tutorials offers to resume ----

await page.locator('.tutorialCard close-button button').click();
await settle();
check(
  'closing leaves no resume bar in the Edit panel',
  (await page.locator('.resumeCard').count()) === 0
);
await page.getByRole('button', { name: 'Project menu' }).click();
await settle();
check(
  'Project menu marks Tutorials as resumable',
  (await page.locator('#tutorialButton').innerText()).includes('Resume')
);
await page.locator('#tutorialButton').click();
await settle();
const resume = page.locator('.resumeLessonCard');
check('Tutorials shows the in-progress lesson to continue', await resume.isVisible());
check(
  'the resume card names the lesson and step',
  (await page.locator('.resumeSection').innerText()).includes('Four-Bar') &&
    (await page.locator('.resumeSection').innerText()).includes('Step 3 of 6')
);
await resume.click();
await card.waitFor();
// Step 2 was finished before the card was closed, so the drawing is on step 3.
check('Continue opens the card where the drawing is', (await stepCount()).startsWith('Step 3'));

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

// ---- the two grounding tasks can be done in either order ----

await page.locator('#joint_D').click();
await page.getByRole('switch', { name: 'Grounded', exact: true }).click();
const tasks = card.locator('.taskList li');
check(
  'grounding D first completes only its own task',
  (await tasks.filter({ hasText: 'Joint A' }).locator('.taskMark').innerText()).trim() ===
    'radio_button_unchecked' &&
    (await tasks.filter({ hasText: 'Joint D' }).locator('.taskMark').innerText()).trim() ===
      'check_circle'
);
await card.getByRole('button', { name: 'Do this step for me' }).click();
await card.getByRole('button', { name: 'Next' }).click();
await page.locator('#joint_A').click();
await page.getByRole('switch', { name: 'Driven Input', exact: true }).click();
check(
  'Step 4 asks for Driven Input, Play, and Stop',
  (await tasks.count()) === 3 && (await card.locator('.taskList li.done').count()) === 1
);
const play = page.locator('.playButton.tutorialPlay');
check(
  'Play keeps its usual fill and gets a yellow ring during the tutorial',
  await play.evaluate((button) => {
    const paint = getComputedStyle(button);
    const token = paint.getPropertyValue('--brand-mid').trim();
    const context = document.createElement('canvas').getContext('2d');
    context.fillStyle = paint.backgroundColor;
    const usualFill = context.fillStyle === token;
    context.fillStyle = paint.boxShadow.match(/rgba?\([^)]+\)/g)?.at(-1) ?? 'transparent';
    return usualFill && context.fillStyle === paint.getPropertyValue('--accent').trim();
  })
);
const beforePlay = await preview.innerHTML();
const playback = filmstrip(page, `${OUT}/frozen-playback`);
await playback.during(50, 8, 'play', () => play.click());
check('playback leaves the preview frozen', (await preview.innerHTML()) === beforePlay);
check(
  'Play leaves Stop as the next task',
  (await card.locator('.taskList li.done').count()) === 2 &&
    (await page.locator('.stopButton.tutorialStop').isEnabled())
);
await playback.during(55, 7, 'stop', () => page.locator('.stopButton.tutorialStop').click());
check(
  'Stop completes the step and returns to the start',
  (await card.locator('.taskList li.done').count()) === 3 &&
    (await page.evaluate(() =>
      ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.isAtStartPose()
    ))
);
await contactSheet(`${OUT}/frozen-playback/*.png`, `${OUT}/frozen-playback.png`, 4, 0.45);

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
