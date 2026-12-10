/**
 * A student snaps three links to a straight line, then follows the tutorial.
 * Bend the actual drawing in Edit and finish with a working input.
 */
import assert from 'node:assert/strict';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { startQuiet } from './quiet-start.mjs';

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const base = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const browser = await chromium.launch();

try {
  let context;
  let page;
  let guided;
  let warning;
  const errors = [];
  const nextButton = () => guided.getByRole('button', { name: 'Next Step', exact: true });
  const next = () => nextButton().click();
  const groundCheck = (id) =>
    guided.getByRole('checkbox', { name: `Turn on Grounded for Joint ${id}.` });

  async function playAndPause() {
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
  }

  async function openTutorial() {
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await startQuiet(context);
    page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    guided = page.locator('app-tutorial-panel');
    warning = guided.getByText(/links are stretched into a straight line/i);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await waitForReady(page);
    await page.getByRole('button', { name: 'Project menu', exact: true }).click();
    await page.locator('#tutorialButton').click();
    await page.getByRole('button', { name: /^Four-Bar/ }).click();
    await guided.locator('.cardLead').waitFor();
  }

  async function menu(x, y, label) {
    await page.mouse.move(x, y);
    await page.mouse.click(x, y, { button: 'right' });
    await page.locator('#contextMenu').getByText(label, { exact: true }).click();
  }

  async function place(x, y) {
    await page.mouse.move(x, y, { steps: 6 });
    await page.mouse.click(x, y);
  }

  async function buildStraight() {
    await menu(430, 430, 'Link');
    await place(570, 430);
    await next();
    await menu(570, 430, 'Link');
    await place(760, 430);
    await menu(760, 430, 'Link');
    await place(960, 430);
    await next();
    await warning.waitFor();
    const targets = page.locator('.tutorialRing[data-tutorial-joint]');
    const targetIds = () =>
      targets.evaluateAll((rings) => rings.map((ring) => ring.dataset.tutorialJoint).sort());
    assert.deepEqual(await targetIds(), ['A', 'D'], 'both free ends are highlighted for grounding');
    assert.equal(await groundCheck('A').isChecked(), false);
    assert.equal(await groundCheck('D').isChecked(), false);
    await menu(430, 430, 'Grounded');
    assert.equal(await groundCheck('A').isChecked(), true);
    assert.equal(await groundCheck('D').isChecked(), false);
    await page.locator('.tutorialRing[data-tutorial-joint="A"]').waitFor({ state: 'hidden' });
    assert.deepEqual(await targetIds(), ['D'], 'only the other end remains highlighted');
    await menu(960, 430, 'Grounded');
    assert.equal(await groundCheck('D').isChecked(), true);
    await next();
    await warning.waitFor();
  }

  async function bend() {
    await page.mouse.move(570, 430);
    await page.mouse.down();
    await page.mouse.move(570, 330, { steps: 14 });
    await page.mouse.up();
    await warning.waitFor({ state: 'hidden' });
  }

  async function drive() {
    await menu(430, 430, 'Driven Input');
  }
  async function finish() {
    await page.mouse.click(430, 430);
    const speed = page.getByRole('textbox', { name: 'Input Speed', exact: true });
    await speed.fill('12');
    await speed.press('Enter');
    await next();
    await guided.locator('.doItButton').click();
    await playAndPause();
    await next();
    assert.match(await guided.locator('.doneLine').innerText(), /You built/);
    assert.ok(await page.getByRole('button', { name: 'Play', exact: true }).isEnabled());
    assert.ok(
      await page.locator('.tabButton.active[aria-label^="Kinematic Analysis"]').isVisible()
    );
  }

  await openTutorial();
  await buildStraight();
  const film = filmstrip(page, 'artifacts/tutorial-fourbar-recovery');
  await film.during(40, 12, 'bend', bend);
  await drive();
  await finish();
  console.log(
    'PASS  bending the fully stretched chain before adding input lets the build reach Kinematic Analysis'
  );

  await context.close();
  await openTutorial();
  await buildStraight();
  await drive();
  await warning.waitFor();
  assert.equal(await guided.locator('.doneLine').count(), 0);
  assert.ok(await guided.getByRole('button', { name: 'Next Step', exact: true }).isDisabled());
  await bend();
  await finish();
  assert.deepEqual(errors, []);
  console.log('PASS  bending the chain after adding input also lets the build finish');
  await page.screenshot({ path: 'artifacts/tutorial-fourbar-recovery/complete.png' });

  await context.close();
  await openTutorial();
  await menu(470, 330, 'Link');
  await place(470, 430);
  await next();
  await menu(470, 330, 'Link');
  await place(680, 230);
  await menu(680, 230, 'Link');
  await place(755, 430);
  await next();
  assert.deepEqual(
    await page
      .locator('.tutorialRing')
      .evaluateAll((rings) => rings.map((ring) => ring.dataset.tutorialJoint).sort()),
    ['B', 'D']
  );
  for (let step = 3; step <= 4; step++) {
    await guided.locator('.doItButton').click();
    await next();
  }
  assert.ok(
    await guided
      .getByRole('checkbox', { name: /Select Joint A to see its Position graph/ })
      .isVisible()
  );
  await guided.locator('.doItButton').click();
  await page
    .locator('app-analysis-panel')
    .getByText('Kinematics of Joint A', { exact: true })
    .waitFor();
  await playAndPause();
  await next();
  assert.ok(await guided.locator('.doneCard').isVisible());
  assert.deepEqual(errors, []);
  console.log('PASS  the graph exercise selects moving A when the learner grounds B');
} finally {
  await browser.close();
}
