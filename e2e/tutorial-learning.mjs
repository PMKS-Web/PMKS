/** Exercise the learner's own controls on laptop screens, including recovery after a mistake. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chooseLesson } from './tutorial-catalog.mjs';
import { waitForReady } from './app-ready.mjs';
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const out = 'artifacts/tutorial-learning';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(6000);
const card = page.locator('.tutorialCard');
const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const click = async (locator) => {
  await locator.first().click();
  await page.waitForTimeout(300);
};
const next = () => click(card.locator('.nextButton button'));
const pendingHighlight = page.locator(
  '.tutorial-mode-next, .tutorial-next, .tutorialPlay, .tutorialRing, [data-emphasis="action"]'
);
async function checkModePrompt(name) {
  const tab = button(name);
  assert.equal(await pendingHighlight.count(), 0, 'no next-step highlight before Next');
  await next();
  assert.ok(
    await tab.evaluate((el) => el.classList.contains('tutorial-mode-next')),
    'mode is highlighted on its step'
  );
}
const assist = () => click(card.locator('.stepAssist'));
const joint = (id) => page.locator('#joint_' + id);
const center = async (locator) => {
  const box = await locator.boundingBox();
  assert(box);
  return [box.x + box.width / 2, box.y + box.height / 2];
};
const drag = async (id) => {
  const [x, y] = await center(joint(id));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 15, y + 25, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(420);
};
const shot = (name) => page.screenshot({ path: out + '/' + name + '.png' });
async function lesson(id) {
  await page.goto(process.env.PMKS_BASE_URL ?? 'http://localhost:4200', {
    waitUntil: 'networkidle',
  });
  await waitForReady(page);
  await click(button('Project menu'));
  await click(page.locator('#tutorialButton'));
  await chooseLesson(page, id);
  await card.waitFor();
  await page.waitForTimeout(450);
}
try {
  await page.addInitScript(() => {
    sessionStorage.clear();
    localStorage.clear();
    localStorage.setItem('tutorialAutoAdvance', 'false');
  });
  await lesson('force');
  await click(button(/^Force Analysis/));
  const optionsButton = button('Tutorial Options');
  const options = card.locator('.cardOptions');
  await optionsButton.press('Enter');
  await options.waitFor();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  assert.ok(!(await options.isVisible()));
  assert.ok(await optionsButton.evaluate((el) => el === document.activeElement));
  assert.ok(await page.locator('app-analysis-setup').isVisible());
  for (const phase of ['setup', 'force']) {
    if (phase === 'force') await next();
    assert.equal(await page.locator('app-analysis-setup').isVisible(), phase === 'setup');
    for (const [width, height] of [
      [1366, 768],
      [1280, 800],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      assert.ok(
        await card.locator('.stepBody').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        'Force instructions fit at ' + width
      );
      await shot(phase + '-' + width);
    }
  }
  const [bx, by] = await center(joint('B')),
    [cx, cy] = await center(joint('C'));
  await page.mouse.click((bx + cx) / 2, (by + cy) / 2);
  await click(
    page.locator('app-edit-panel button-block').filter({ hasText: 'Force' }).locator('button')
  );
  assert.equal(await card.locator('.nextButton').count(), 0);
  await page.mouse.click(...(await center(page.locator('#forcesHolder .forceLine').first())));
  await click(button('Flip Force'));
  assert.equal(await page.locator('[data-emphasis]').count(), 0);
  await shot('flipped');
  const navigation = card.locator('.actionsEnd');
  const position = await navigation.boundingBox();
  await click(optionsButton);
  assert.deepEqual(await navigation.boundingBox(), position);
  await click(card.locator('.cardTitle'));
  assert.ok(!(await options.isVisible()));
  await checkModePrompt(/^Force Analysis/);
  await click(button('Back'));
  await checkModePrompt(/^Force Analysis/);
  await click(button(/^Force Analysis/));
  await click(joint('A'));
  assert.equal(await card.locator('.nextButton').count(), 0);
  const rail = await page.locator('.rowScrubber').boundingBox();
  await page.mouse.move(rail.x + 10, rail.y + rail.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width * 0.3, rail.y + rail.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await shot('first-peak');
  const readings = card.locator('.readingComparison dd');
  const torqueStats = page.locator('.statsInlineRow').filter({ hasText: 'N·cm' }).first();
  assert.match(await torqueStats.locator('.readingCue').innerText(), /MAX/i);
  assert.match(await readings.first().innerText(), /0.59 N·cm/);
  assert.match(await torqueStats.innerText(), /0.59 N·cm[\s\S]*−0.55 N·cm/);
  await checkModePrompt('Edit');
  assert.equal(await page.locator('.readingCue').count(), 0);
  await click(button('Edit'));
  await page.mouse.click(...(await center(page.locator('#forcesHolder .forceLine').first())));
  const field = page.getByRole('textbox', { name: /Magnitude and Angle Magnitude/ });
  const cue = page.locator('app-edit-panel [data-emphasis]');
  await field.waitFor();
  assert.equal(await cue.getAttribute('data-emphasis'), 'action');
  assert.ok(await field.evaluate((el) => !!el.closest('[data-emphasis]')));
  await shot('change-magnitude');
  await field.fill('1.5');
  await field.press('Enter');
  await page.waitForTimeout(350);
  assert.equal(await card.locator('.nextButton').count(), 0);
  assert.equal(await cue.getAttribute('data-emphasis'), 'action');
  await field.fill('2');
  await field.press('Enter');
  assert.equal(await cue.count(), 0);
  await checkModePrompt(/^Force Analysis/);
  assert.equal(await cue.getAttribute('data-emphasis'), 'reading');
  await shot('compare-magnitude');
  await click(button(/^Force Analysis/));
  assert.equal(await cue.count(), 0);
  await click(joint('A'));
  await shot('second-peak');
  assert.match(await torqueStats.locator('.readingCue').innerText(), /MAX/i);
  assert.match(await readings.first().innerText(), /0.59 N·cm/);
  assert.match(await readings.last().innerText(), /1.18 N·cm/);
  assert.match(await torqueStats.innerText(), /1.18 N·cm[\s\S]*−1.10 N·cm/);
  await click(button('Back'));
  await click(button('Back'));
  // Back changes the card, but the graph still shows the doubled load.
  assert.equal(await page.locator('.readingCue').count(), 0);
  await next();
  await next();
  assert.match(await torqueStats.locator('.readingCue').innerText(), /MAX/i);
  await next();
  assert.ok(await card.locator('.learned').isVisible());
  console.log('PASS force comparison and laptop layout');
  await lesson('four-bar');
  for (let i = 0; i < 4; i++) {
    await assist();
    await next();
  }
  await click(page.locator('.stopButton'));
  await drag('B');
  assert.equal(await card.locator('li.done').count(), 0);
  await drag('C');
  assert.equal(await card.locator('li.done').count(), 1);
  await click(button('Undo'));
  await checkModePrompt(/^Kinematic Analysis/);
  await assist();
  await next();
  await click(button('Done'));
  await click(page.locator('.stopButton'));
  await click(button('Edit'));
  await click(joint('C'));
  await click(page.locator('app-edit-panel [aria-label^=Delete]'));
  await click(page.locator('.resumeCard'));
  assert.ok(!(await page.locator('.doneCard').isVisible()));
  await shot('resumed');
  console.log('PASS requested joint and resume after deletion');
  await lesson('six-bar');
  await click(joint('B'));
  await click(page.locator('app-edit-panel [aria-label^=Delete]'));
  await shot('restart-notice');
  const message = await card.locator('.cardNotice .panelNotice__copy').boundingBox();
  const restartBox = await button('Restart Tutorial').boundingBox();
  assert.ok(restartBox.y > message.y + message.height, 'Restart sits below the warning text');
  await click(button('Restart Tutorial'));
  await click(button('Replace and Start'));
  await joint('B').waitFor();
  assert.ok(await card.locator('.stepAssist').isVisible());
  console.log('PASS missing starter recovery');
  await lesson('kinematic');
  for (let i = 0; i < 3; i++) {
    await assist();
    await next();
  }
  const start = await center(joint('B'));
  const end = await center(joint('C'));
  await page.mouse.click(...start.map((v, i) => v + (end[i] - v) * 0.3));
  await page
    .getByText(/^Kinematics of Link BCE/)
    .first()
    .waitFor();
  await assist();
  await page
    .getByText(/^Kinematics of Joint E/)
    .first()
    .waitFor();
  await next();
  assert.match(await card.innerText(), /Compare a Change/);
  console.log('PASS assistance restores the tracer graph from Link BCE');
  await click(optionsButton);
  await shot('options');
  const restart = button('Restart Tutorial');
  const toggle = page.getByRole('switch', { name: 'Move On Automatically' });
  assert.ok((await center(restart))[1] > (await center(toggle))[1]);
  const popover = await options.boundingBox();
  assert.ok(popover.y + popover.height < (await optionsButton.boundingBox()).y);
  await click(restart);
  await click(button('Replace and Start'));
  assert.match(await card.innerText(), /Step 1 of 5/);
  assert.ok(!(await restart.isVisible()));
  console.log('PASS options and restart');
  assert.deepEqual(errors, []);
} catch (e) {
  await shot('failure');
  console.error(errors);
  throw e;
} finally {
  await browser.close();
}
