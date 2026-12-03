/**
 * A student snaps three links to a straight line, then follows the tutorial.
 * Bend the actual drawing in Edit and finish on a useful velocity.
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
  let assist;
  const errors = [];
  const next = () => guided.getByRole('button', { name: 'Next Step', exact: true }).click();

  async function openTutorial() {
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await startQuiet(context);
    page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    guided = page.locator('app-tutorial-panel');
    warning = guided.getByText(/links are stretched into a straight line/i);
    assist = guided.getByRole('button', { name: 'Do This Step For Me', exact: true });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await waitForReady(page);
    await page.getByRole('button', { name: 'Project menu', exact: true }).click();
    await page.locator('#tutorialButton').click();
    await page.getByRole('button', { name: /^Build a Four-Bar/ }).click();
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
    await menu(430, 430, 'Grounded');
    await menu(960, 430, 'Grounded');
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
    await next();
  }

  async function finish() {
    await assist.click();
    const done = guided.locator('.doneLine');
    await done.waitFor();
    const result = await done.innerText();
    const reading = result.match(/at\s+([\d.]+)\s+cm\/s/);
    assert.ok(
      Number(reading?.[1]) > 0,
      `the bent mechanism finishes on a nonzero reading: ${result}`
    );
  }

  await openTutorial();
  await buildStraight();
  const film = filmstrip(page, 'artifacts/tutorial-fourbar-recovery');
  await film.during(40, 12, 'bend', bend);
  await drive();
  await finish();
  console.log(
    'PASS  bending the fully stretched chain before adding input allows a useful reading'
  );

  await context.close();
  await openTutorial();
  await buildStraight();
  await drive();
  await warning.waitFor();
  assert.equal(await guided.locator('.doneCard').count(), 0);
  assert.equal(
    await assist.count(),
    0,
    'a fully stretched chain must not offer a velocity reading'
  );

  await bend();
  const slow = guided.getByText(/Input Speed.*10 RPM/i);
  await slow.waitFor();
  assert.equal(
    await assist.count(),
    0,
    'the incorrectly fitted speed also blocks assisted completion'
  );
  await place(430, 430);
  const speed = page.getByRole('textbox', { name: 'Input Speed', exact: true });
  await speed.fill('10');
  await speed.press('Enter');
  await slow.waitFor({ state: 'hidden' });
  await finish();
  assert.deepEqual(errors, []);
  console.log(
    'PASS  the wrong-order build recovers when the student bends it and sets Input Speed'
  );
  await page.screenshot({ path: 'artifacts/tutorial-fourbar-recovery/complete.png' });
} finally {
  await browser.close();
}
