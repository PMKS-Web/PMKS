// Slider-crank tutorial guidance and recovery for previously saved drawings.
// PMKS_PLAYWRIGHT_DIR=.. PMKS_BASE_URL=http://localhost:4392 node e2e/tutorial-slider-recovery.mjs
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { startQuiet } from './quiet-start.mjs';

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const base = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const out = 'artifacts/tutorial-slider-recovery';
const browser = await chromium.launch();
const errors = [];
const checks = [];
const check = (name, result) => {
  checks.push({ name, passed: Boolean(result) });
  console.log(`${result ? 'PASS' : 'FAIL'}  ${name}`);
};

/** Each case starts on a new drawing in a disposable Chromium context. */
async function openBuild() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await startQuiet(context);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/ERR_|favicon|fonts\./.test(message.text())) {
      errors.push(`${message.text()} ${message.location().url}`);
    }
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await page.getByRole('button', { name: 'Project menu', exact: true }).click();
  await page.locator('#tutorialButton').click();
  await page.getByRole('button', { name: /^Sliding Link/ }).click();
  const guide = page.locator('app-tutorial-panel');
  await guide.waitFor();
  const step = (n) => guide.getByRole('button', { name: 'Step ' + n, exact: true });

  async function joint(id) {
    const mark = page.locator('#joint_' + id).first();
    await mark.waitFor();
    const box = await mark.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async function draw(from, to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.click(from.x, from.y, { button: 'right' });
    await page.locator('.cdk-overlay-container').getByText('Link', { exact: true }).first().click();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.click(to.x, to.y);
  }

  // A short crank, a longer coupler, and a horizontal slot at the other end.
  await draw({ x: 450, y: 565 }, { x: 450, y: 470 });
  await step(2).click();
  await draw(await joint('B'), { x: 850, y: 565 });
  await step(3).click();
  const select = async (id) => {
    const point = await joint(id);
    await page.mouse.click(point.x, point.y);
  };
  const edit = page.locator('app-edit-panel');
  const groundSwitch = () =>
    edit.locator('toggle-block', { hasText: 'Grounded' }).getByRole('switch');
  const ground = async (id, enabled = true) => {
    await select(id);
    await groundSwitch().setChecked(enabled);
  };
  const type = async (id, name) => {
    await select(id);
    await edit.locator('segmented-block button', { hasText: name }).click();
  };
  const angle = () => edit.locator('input-block', { hasText: 'Slider Angle' }).locator('input');
  const assist = async () => {
    await guide.getByRole('button', { name: 'Do This Step For Me', exact: true }).click();
    await guide.locator('.tutorialCard.assisting').waitFor({ state: 'hidden' });
  };
  const showSummary = () =>
    guide.locator('.cardActions').getByRole('button', { name: 'Next Step', exact: true }).click();
  return {
    context,
    page,
    guide,
    step,
    ground,
    groundSwitch,
    type,
    angle,
    assist,
    select,
    showSummary,
  };
}

// Load the joint states an older session could have saved before guided controls existed.
async function legacyJoint(page, id, change) {
  await page.evaluate(
    ({ id, change }) => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      const mechanism = grid.mechanismSrv;
      const joint = mechanism.joints.find((part) => part.id === id);
      if (typeof change === 'boolean') {
        mechanism.activeObjService.updateSelectedObj(joint);
        if (joint.ground !== change) mechanism.toggleGround();
      } else if (typeof change === 'number') {
        joint.angle_rad = (change * Math.PI) / 180;
        mechanism.updateMechanism(true);
      } else {
        const guide = ng.getComponent(document.querySelector('app-tutorial-panel'));
        guide.tutorial.construction.jointTypes.set(joint, change);
      }
      ng.applyChanges(grid);
    },
    { id, change }
  );
}

try {
  // The current UI blocks early grounding. An older drawing may still have it.
  {
    const { context, page, guide, step, groundSwitch, assist, select, showSummary } =
      await openBuild();
    await select('C');
    const control = groundSwitch();
    const box = await control.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    check(
      'the Edit panel blocks grounding C before the joint type step',
      !(await control.isChecked())
    );
    await legacyJoint(page, 'C', true);
    check(
      'previously grounded C still leaves the joint type step first',
      !(await step(4).isEnabled())
    );
    check(
      'Pin-in-slot is still requested on C before the grouped grounding step',
      /Joint C/i.test(await guide.locator('.stepTitle').last().innerText())
    );
    await assist();
    await step(4).click();
    const groundedA = guide.getByRole('checkbox', { name: 'Turn on Grounded for Joint A.' });
    const groundedC = guide.getByRole('checkbox', { name: 'Turn on Grounded for Joint C.' });
    check(
      'the two support checkboxes separately track an already-grounded joint',
      !(await groundedA.isChecked()) && (await groundedC.isChecked())
    );
    await assist();
    await step(5).click();
    check(
      'the short crank still drives at A',
      await guide.getByRole('checkbox', { name: 'Turn on Driven Input for Joint A.' }).isVisible()
    );
    await assist();
    check(
      'final assistance leaves the sliding build playing in Edit',
      (await page.locator('.tabButton.active[aria-label="Edit"]').isVisible()) &&
        (await page.getByRole('button', { name: 'Pause', exact: true }).isVisible())
    );
    const film = filmstrip(page, out + '/early-ground-finish');
    const start = await page
      .locator('#joint_C')
      .first()
      .evaluate((joint) => joint.getBoundingClientRect().x);
    await film.during(45, 12, 'play', async () => {
      await page.waitForFunction((position) => {
        const joint = document.querySelector('#joint_C');
        const elapsed = parseFloat(document.getElementById('playbackTime')?.textContent ?? '0');
        return elapsed > 0.2 && joint && Math.abs(joint.getBoundingClientRect().x - position) > 15;
      }, start);
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
    });
    await showSummary();
    await guide.locator('.doneCard').waitFor();
    check(
      'playing the build from Edit unlocks Summary',
      (await guide.locator('.doneCard').isVisible()) &&
        (await page.locator('.tabButton.active[aria-label="Edit"]').isVisible())
    );
    await page.screenshot({ path: out + '/finished-slider.png' });
    await context.close();
  }

  // Grounding the shared hinge takes away motion. Fix that switch and continue.
  {
    const { context, page, guide, step, ground, assist, showSummary } = await openBuild();
    await legacyJoint(page, 'B', true);
    const warning = guide.locator('.warnHint').filter({ hasText: /(?=.*ground)(?=.*Joint B)/i });
    check('wrong ground gives a targeted recovery at the shared hinge', await warning.isVisible());
    check(
      'the guide does not offer assistance while the shared hinge is grounded',
      !(await guide.getByRole('button', { name: 'Do This Step For Me', exact: true }).isVisible())
    );
    await page.screenshot({ path: out + '/middle-ground.png' });
    await ground('B', false);
    check('the recovery clears when B is free again', !(await warning.isVisible()));
    await assist();
    await step(4).click();
    await assist();
    await step(5).click();
    await assist();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await showSummary();
    await guide.locator('.doneCard').waitFor();
    check(
      'freeing B lets the student complete the lesson',
      await guide.locator('.doneCard').isVisible()
    );
    await context.close();
  }

  // Selecting a slot at the other end used to silently drive the long coupler.
  {
    const { context, page, guide, step, type, assist, showSummary } = await openBuild();
    await legacyJoint(page, 'A', true);
    await legacyJoint(page, 'A', 'pin-in-slot');
    await legacyJoint(page, 'C', true);
    check(
      'a slot on the pivot cannot turn the coupler into the crank',
      !(await step(5).isEnabled())
    );
    await step(3).click();
    const warning = guide.locator('.warnHint').filter({ hasText: /(?=.*revolute)(?=.*Joint A)/i });
    check('the guide names the Revolute fix at the crank pivot', await warning.isVisible());
    await page.screenshot({ path: out + '/wrong-slot.png' });
    await type('A', 'Revolute');
    await step(3).click();
    check(
      'after fixing A the card names C for the slot',
      /Joint C/i.test(await guide.locator('.stepTitle').last().innerText())
    );
    await assist();
    await step(4).click();
    await step(5).click();
    await assist();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await showSummary();
    await guide.locator('.doneCard').waitFor();
    check(
      'repairing the crank pivot finishes the build after adding the input',
      await guide.locator('.doneCard').isVisible()
    );
    await context.close();
  }

  // The ground step finishes the slot angle and adds the missing ground in one edit.
  {
    const { context, page, step, ground, type, angle, assist, select } = await openBuild();
    await type('C', 'Pin-in-slot');
    await step(4).click();
    await ground('C');
    await legacyJoint(page, 'C', 25);
    const sliderAngle = angle();
    check(
      'the Edit panel leaves Slider Angle unhighlighted during grounding',
      await sliderAngle.evaluate((control) => !control.closest('.tutorial-next'))
    );
    const film = filmstrip(page, out + '/correct-slot');
    await film.during(45, 8, 'assist', assist);
    await step(5).click();
    const grounded = (id) =>
      page.evaluate((name) => {
        const grid = ng.getComponent(document.querySelector('app-new-grid'));
        return grid.mechanismSrv.joints.find(({ id }) => id === name).ground;
      }, id);
    await select('C');
    check(
      'the ground step fixes the angle and adds the missing ground',
      (await grounded('A')) &&
        (await grounded('C')) &&
        parseFloat(await sliderAngle.inputValue()) === 0
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await select('C');
    check(
      'one Undo restores the previous angle and preserves the early ground',
      !(await grounded('A')) &&
        (await grounded('C')) &&
        parseFloat(await sliderAngle.inputValue()) === 25
    );
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await select('C');
    check(
      'one Redo restores the horizontal grounded slot and fixed crank pivot',
      (await grounded('A')) &&
        (await grounded('C')) &&
        parseFloat(await sliderAngle.inputValue()) === 0
    );
    await context.close();
  }
  check('the slider challenge raised no browser errors', errors.length === 0);
  assert.equal(checks.filter(({ passed }) => !passed).length, 0);
} finally {
  await browser.close();
  await mkdir(out, { recursive: true });
  await writeFile(out + '/report.json', JSON.stringify({ checks, errors }, null, 2));
}
