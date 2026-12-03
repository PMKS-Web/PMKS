// Slider-crank tutorial recovery, using the canvas menus and Edit controls a student sees.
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
  await page.getByRole('button', { name: /^Build a Slider-Crank/ }).click();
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
  await draw(await joint('B'), { x: 850, y: 565 });
  await step(3).click();
  const select = async (id) => {
    const point = await joint(id);
    await page.mouse.click(point.x, point.y);
  };
  const edit = page.locator('app-edit-panel');
  const ground = async (id, enabled = true) => {
    await select(id);
    const control = edit.locator('toggle-block', { hasText: 'Grounded' }).getByRole('switch');
    await control.setChecked(enabled);
  };
  const type = async (id, name) => {
    await select(id);
    await edit.locator('segmented-block button', { hasText: name }).click();
  };
  const angle = () => edit.locator('input-block', { hasText: 'Slider Angle' }).locator('input');
  const assist = () =>
    guide.getByRole('button', { name: 'Do This Step For Me', exact: true }).click();
  const finish = async () => {
    await step(7).click();
    await assist();
    await guide.locator('.doneCard').waitFor();
  };
  return { context, page, guide, step, edit, ground, type, angle, assist, finish, select };
}

try {
  // An outer pivot can be grounded early. It cannot swap the crank and coupler.
  {
    const { context, page, guide, step, ground, assist, select } = await openBuild();
    await ground('C');
    check(
      'Ground C early keeps Ground A as the first outstanding ground',
      !(await step(4).isEnabled())
    );
    await ground('A');
    await step(5).click();
    check(
      'the horizontal slot still belongs on C',
      /joint C/i.test(await guide.locator('.stepTitle').last().innerText())
    );
    await assist();
    await step(6).click();
    check(
      'the short crank still drives at A',
      /joint A/i.test(await guide.locator('.stepTitle').last().innerText())
    );
    await assist();
    const film = filmstrip(page, out + '/early-ground-finish');
    await step(7).click();
    await page
      .getByRole('button', { name: /^Kinematic Analysis/ })
      .first()
      .click();
    const start = await page
      .locator('#joint_C')
      .first()
      .evaluate((joint) => joint.getBoundingClientRect().x);
    await film.during(45, 12, 'play', async () => {
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await page.waitForFunction((position) => {
        const joint = document.querySelector('#joint_C');
        const elapsed = parseFloat(document.getElementById('playbackTime')?.textContent ?? '0');
        return elapsed > 0.2 && joint && Math.abs(joint.getBoundingClientRect().x - position) > 15;
      }, start);
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
    });
    await select('C');
    check(
      'selecting the moving slider in Kinematic Analysis finishes the lesson',
      (await guide.locator('.doneCard').isVisible()) &&
        /joint C.*cm\/s/.test(await guide.locator('.doneLine').innerText())
    );
    await page.screenshot({ path: out + '/read-slider-velocity.png' });
    await context.close();
  }

  // Grounding the shared hinge takes away motion. Fix that switch and continue.
  {
    const { context, page, guide, step, ground, assist, finish } = await openBuild();
    await ground('A');
    await step(4).click();
    await ground('B');
    const warning = guide.locator('.warnHint').filter({ hasText: /(?=.*ground)(?=.*joint B)/i });
    check('wrong ground gives a targeted recovery at the shared hinge', await warning.isVisible());
    check(
      'the guide does not offer assistance while the shared hinge is grounded',
      !(await guide.getByRole('button', { name: 'Do This Step For Me', exact: true }).isVisible())
    );
    await page.screenshot({ path: out + '/middle-ground.png' });
    await ground('B', false);
    check('the recovery clears when B is free again', !(await warning.isVisible()));
    await ground('C');
    await step(5).click();
    await assist();
    await step(6).click();
    await assist();
    await finish();
    check(
      'freeing B lets the student complete the lesson',
      await guide.locator('.doneCard').isVisible()
    );
    await context.close();
  }

  // Selecting a slot at the other end used to silently drive the long coupler.
  {
    const { context, page, guide, step, ground, type, assist, finish } = await openBuild();
    await ground('A');
    await type('A', 'Pin-in-slot');
    await ground('C');
    check(
      'a slot on the pivot cannot turn the coupler into the crank',
      !(await step(6).isEnabled())
    );
    await step(5).click();
    const warning = guide.locator('.warnHint').filter({ hasText: /(?=.*revolute)(?=.*joint A)/i });
    check('the guide names the Revolute fix at the crank pivot', await warning.isVisible());
    await page.screenshot({ path: out + '/wrong-slot.png' });
    await type('A', 'Revolute');
    await step(5).click();
    check(
      'after fixing A the card names C for the slot',
      /joint C/i.test(await guide.locator('.stepTitle').last().innerText())
    );
    await assist();
    await step(6).click();
    await assist();
    await finish();
    check(
      'repairing the crank pivot reaches a velocity',
      await guide.locator('.doneCard').isVisible()
    );
    await context.close();
  }

  // Type and angle assistance are one undoable edit on the correct end.
  {
    const { context, page, step, edit, ground, type, angle, assist, select } = await openBuild();
    await ground('A');
    await ground('C');
    await step(5).click();
    await type('C', 'Prismatic');
    const sliderAngle = angle();
    await sliderAngle.fill('25 deg');
    await sliderAngle.press('Enter');
    const film = filmstrip(page, out + '/correct-slot');
    await film.during(45, 8, 'assist', assist);
    await step(6).click();
    await select('C');
    const picked = (name) =>
      edit.locator('segmented-block button', { hasText: name }).getAttribute('aria-pressed');
    check(
      'assistance makes C a horizontal pin-in-slot',
      (await picked('Pin-in-slot')) === 'true' && parseFloat(await sliderAngle.inputValue()) === 0
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await select('C');
    check(
      'one Undo restores both Prismatic and 25 degrees',
      (await picked('Prismatic')) === 'true' && parseFloat(await sliderAngle.inputValue()) === 25
    );
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await select('C');
    check(
      'one Redo restores the horizontal slot',
      (await picked('Pin-in-slot')) === 'true' && parseFloat(await sliderAngle.inputValue()) === 0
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
