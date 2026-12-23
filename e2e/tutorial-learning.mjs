/** Exercise the learner's own controls on laptop screens, including recovery after a mistake. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { filmstrip } from './filmstrip.mjs';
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
const assist = async () => {
  const action = card.locator('.stepAssist');
  const count = await card.locator('.taskList li').count();
  for (let i = 0; i < count && (await action.isVisible()); i++) await click(action);
};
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
    waitUntil: 'domcontentloaded',
    timeout: 20000,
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
  assert.match(
    await card.locator('.tipLine').innerText(),
    /Link makes the force rotate[\s\S]*Grid keeps the force pointing in a fixed direction/
  );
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
  const playhead = page.locator('.rowScrubber');
  const parked = await playhead.inputValue();
  assert.notEqual(parked, '0');
  const stop = page.locator('.stopButton');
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
  assert.equal(
    await playhead.inputValue(),
    parked,
    'Step 4 keeps the pose from the torque reading'
  );
  assert.ok(await stop.isEnabled());
  await checkModePrompt(/^Force Analysis/);
  assert.match(await card.innerText(), /Step 5 of 5[\s\S]*Compare the Peaks/);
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
  await click(button('Back'));
  await click(card.locator('close-button button'));
  await click(button('Edit'));
  if (await stop.isEnabled()) await click(stop);
  await page.mouse.click(...(await center(page.locator('#forcesHolder .forceLine').first())));
  await click(page.getByRole('button', { name: 'Link (BC)', exact: true }));
  await click(button('Project menu'));
  await click(page.locator('#tutorialButton'));
  await click(page.locator('.resumeLessonCard'));
  await card.getByText(/set its magnitude to 1 N to take a fresh reading/).waitFor();
  assert.equal(await readings.count(), 0);
  console.log('PASS changing the force reference frame invalidates the torque comparison');
  await lesson('four-bar');
  for (let i = 0; i < 4; i++) {
    await assist();
    await next();
  }
  await drag('B');
  assert.equal(await card.locator('li.done').count(), 0);
  await drag('C');
  assert.equal(await card.locator('li.done').count(), 1);
  await click(button('Undo'));
  assert.equal(await card.locator('li.done').count(), 2);
  assert.ok(!(await button('Redo').evaluate((el) => el.classList.contains('tutorialHistory'))));
  await checkModePrompt(/^Kinematic Analysis/);
  await assist();
  await click(card.locator('close-button button'));
  await click(page.locator('.stopButton'));
  await click(button('Edit'));
  await click(joint('C'));
  await click(page.locator('app-edit-panel [aria-label^=Delete]'));
  await click(button('Project menu'));
  await click(page.locator('#tutorialButton'));
  await click(page.locator('.resumeLessonCard'));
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
  assert.match(
    await card.locator('.tipLine').innerText(),
    /Path, under Show on Drawing, turns a path off and on/
  );
  await click(card.locator('.stepAssist'));
  assert.equal(await card.locator('.taskList li.done').count(), 1);
  await click(joint('E'));
  const velocity = page
    .locator('app-edit-panel .velocityCue')
    .getByRole('button', { name: 'Velocity', exact: true });
  await click(velocity);
  assert.equal(await card.locator('.taskList li.done').count(), 2);
  assert.equal(await velocity.count(), 0);
  await next();
  assert.equal(await card.locator('.tipLine').count(), 0);
  const kinematic = filmstrip(page, out + '/kinematic-play-and-edit');
  await kinematic.during(70, 9, 'play-and-stop', async () => {
    await click(button('Play'));
    assert.ok(await stop.evaluate((el) => el.classList.contains('tutorialStop')));
    assert.ok(
      await card.locator('.taskList .iconOnly mat-icon').filter({ hasText: 'stop' }).isVisible()
    );
    await click(stop);
  });
  assert.equal(await playhead.inputValue(), '0');
  await next();
  const scrubCue = playhead.and(page.locator('.tutorialScrub'));
  assert.equal(await scrubCue.count(), 0);
  await click(button(/^Kinematic Analysis/));
  await click(joint('E'));
  await scrubCue.waitFor();
  const kinematicRail = await playhead.boundingBox();
  await kinematic.during(55, 9, 'scrub-highlight', async () => {
    const y = kinematicRail.y + kinematicRail.height / 2;
    await page.mouse.move(kinematicRail.x + 12, y);
    await page.mouse.down();
    await page.mouse.move(kinematicRail.x + kinematicRail.width * 0.3, y, { steps: 12 });
    await page.mouse.up();
  });
  assert.equal(await scrubCue.count(), 0);
  await next();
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
  assert.match(await card.locator('.tipLine').innerText(), /local minimum instead of zero/);
  await next();
  assert.match(await card.innerText(), /Compare a Change/);
  assert.equal(await card.locator('.tipLine').count(), 0);
  console.log('PASS assistance restores the tracer graph from Link BCE');
  const [, beforeY] = await center(joint('C'));
  await kinematic.during(55, 9, 'lower-joint-c', () => assist());
  assert.ok((await center(joint('C')))[1] - beforeY > 25, 'assistance visibly lowers Joint C');
  await page
    .getByText(/^Kinematics of Joint E/)
    .first()
    .waitFor();
  assert.match(await card.locator('.readingComparison dd').last().innerText(), /\d/);
  await next();
  assert.match(await card.innerText(), /Step 6 of 6/);
  assert.match(await card.innerText(), /look at its Angular Velocity graph under Rotation/);
  assert.equal(await card.locator('.readingComparison').count(), 0);
  assert.equal(await card.locator('.nextButton').count(), 0);
  const linkStart = await center(joint('B'));
  const linkEnd = await center(joint('C'));
  await page.mouse.click(...linkStart.map((v, i) => v + (linkEnd[i] - v) * 0.3));
  await page
    .getByText(/^Kinematics of Link BCE/)
    .first()
    .waitFor();
  assert.match(await card.innerText(), /Selecting a joint shows the motion of that point/);
  await shot('kinematic-link-graph');
  console.log('PASS kinematic Stop, visible Joint C move, and link graphs');
  await click(optionsButton);
  await shot('options');
  const restart = button('Restart Tutorial');
  const toggle = page.getByRole('switch', { name: 'Move On Automatically' });
  assert.ok((await center(restart))[1] > (await center(toggle))[1]);
  const popover = await options.boundingBox();
  assert.ok(popover.y + popover.height < (await optionsButton.boundingBox()).y);
  await click(restart);
  await click(button('Replace and Start'));
  assert.match(await card.innerText(), /Step 1 of 6/);
  assert.ok(!(await restart.isVisible()));
  console.log('PASS options and restart');
  await lesson('scotch-yoke');
  await assist();
  await next();
  await assist();
  await next();
  assert.ok(await page.locator('.doneCard').isVisible());
  await card.locator('.doors action-card button').first().hover();
  await shot('summary-hover');
  await click(button('Done'));
  await click(button('Edit'));
  assert.equal(await page.locator('.resumeCard').count(), 0);
  await click(button('Project menu'));
  assert.ok(!(await page.locator('#tutorialButton').innerText()).includes('Resume'));
  await click(page.locator('#tutorialButton'));
  assert.equal(await page.locator('.resumeLessonCard').count(), 0);
  console.log('PASS Done finishes the tutorial with no resume prompt left behind');
  assert.deepEqual(errors, []);
} catch (e) {
  await shot('failure').catch(() => {});
  console.error(errors);
  throw e;
} finally {
  await browser.close();
}
