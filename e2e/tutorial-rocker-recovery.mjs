/**
 * Real canvas gestures for the rocker tutorials: recover from a misplaced
 * cylinder, an in-progress placement, an endpoint merge, and the wrong slot type.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/tutorial-rocker-recovery.mjs
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { startQuiet } from './quiet-start.mjs';

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const base = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const out = 'artifacts/tutorial-rocker-recovery';
const browser = await chromium.launch();

const crankBase = { x: 548, y: 455 };
const crankEnd = { x: 619, y: 285 };
const armBase = { x: 920, y: 480 };
const armEnd = { x: 500, y: 225 };
const cylinderBase = { x: 846, y: 455 };
const cylinderRocker = /^Build a Cylinder-Driven Rocker/;
const slotRocker = /^Build a Pin-in-Slot Rocker/;
const results = [];
const pageErrors = [];

const guide = (page) => page.locator('app-tutorial-panel');
const assist = (page) => guide(page).getByRole('button', { name: 'Do This Step For Me' });
const warning = (page) => guide(page).locator('.warnHint').first();
const step = (page, n) => guide(page).getByRole('button', { name: 'Step ' + n, exact: true });
const undo = (page) => page.getByRole('button', { name: 'Undo', exact: true });
const joint = (page, id) =>
  page
    .locator('#joint_' + id)
    .first()
    .evaluate((element) => {
      const box = element.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });

async function state(page) {
  return page.locator('app-new-grid').evaluate((host) => {
    const mechanism = ng.getComponent(host).mechanismSrv;
    const pin = mechanism.joints.find((part) => part.id === 'B');
    return {
      links: mechanism.links.length,
      cylinders: mechanism.sealedStructures().length,
      pin: pin && { rotates: pin.rotates, carrier: pin.carrier?.id },
    };
  });
}

async function open(page, build) {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitForReady(page);
  await page.getByRole('button', { name: 'Project menu', exact: true }).click();
  await page.locator('#tutorialButton').click();
  await page.getByRole('button', { name: build }).click();
  await step(page, 1).waitFor();
}

async function openCanvasTool(page, at, label) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page
    .locator('#contextMenu .cm-row')
    .filter({ has: page.locator('.cm-row__label').getByText(label, { exact: true }) })
    .click();
}

async function place(page, from, to, tool = 'Link') {
  await openCanvasTool(page, from, tool);
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.click(to.x, to.y);
}

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let n = 1; n <= 12; n++) {
    await page.mouse.move(from.x + ((to.x - from.x) * n) / 12, from.y + ((to.y - from.y) * n) / 12);
    await page.waitForTimeout(26);
  }
  await page.waitForTimeout(180);
  await page.mouse.up();
}

async function drawCrank(page) {
  await place(page, crankBase, crankEnd);
  await step(page, 2).click();
  await waitForReady(page);
}

async function drawSlotArms(page) {
  await drawCrank(page);
  await place(page, armBase, armEnd);
  await step(page, 3).click();
  await waitForReady(page);
}

async function check(name, build, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await startQuiet(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => pageErrors.push(error.message));
  try {
    await open(page, build);
    await run(page);
    results.push({ name, passed: true });
    console.log('PASS  ' + name);
  } catch (error) {
    results.push({ name, passed: false, error: error.message });
    console.error('FAIL  ' + name + ' — ' + error.message);
    await page.screenshot({ path: out + '/failure-' + results.length + '.png' }).catch(() => {});
  } finally {
    await context.close();
  }
}

try {
  await mkdir(out, { recursive: true });
  await check(
    'A missed cylinder attachment explains how to recover',
    cylinderRocker,
    async (page) => {
      await drawCrank(page);
      const pin = await joint(page, 'B');
      await place(page, cylinderBase, { x: pin.x - 45, y: pin.y - 10 }, 'Cylinder');
      assert.match(await warning(page).innerText(), /separate from the link.*Undo or delete/);
      assert.equal((await state(page)).cylinders, 1);
      assert.equal(await assist(page).isVisible(), false);
      await undo(page).click();
      await assist(page).waitFor();
      assert.equal((await state(page)).cylinders, 0);

      await place(page, await joint(page, 'B'), cylinderBase, 'Cylinder');
      await step(page, 3).click();
      assert.equal((await state(page)).cylinders, 1);
    }
  );

  await check('Assistance clears the pending cylinder preview', cylinderRocker, async (page) => {
    await drawCrank(page);
    await openCanvasTool(page, cylinderBase, 'Cylinder');
    await page.mouse.move(658, 338, { steps: 8 });
    const preview = page.locator('.cylinder-preview');
    await preview.waitFor();
    const frames = filmstrip(page, out + '/pending-cylinder', {
      x: 495,
      y: 230,
      width: 915,
      height: 470,
    });
    await frames.during(65, 9, 'assist', () => assist(page).click());
    assert.equal(await preview.count(), 0);
    assert.equal((await state(page)).cylinders, 1);
    await page.mouse.move(710, 370, { steps: 6 });
    assert.equal(await preview.count(), 0);
    await step(page, 3).click();
  });

  await check(
    'An accidental endpoint merge calls for Undo before adding an arm',
    slotRocker,
    async (page) => {
      await drawSlotArms(page);
      const from = await joint(page, 'B');
      const to = await joint(page, 'D');
      const frames = filmstrip(page, out + '/endpoint-merge', {
        x: 330,
        y: 175,
        width: 690,
        height: 475,
      });
      await frames.during(65, 10, 'merge', () => drag(page, from, to));
      assert.match(await warning(page).innerText(), /share a joint.*Undo that connection/);
      assert.equal((await state(page)).links, 2);
      assert.equal(await assist(page).isVisible(), false);
      await undo(page).click();
      await step(page, 3).click();
      assert.equal((await state(page)).links, 2);
      assert.match(await guide(page).locator('.stepTitle').innerText(), /Cut a Slot for Joint B/);
    }
  );

  await check(
    'Assistance changes a Prismatic joint on the correct arm to Pin-in-slot',
    slotRocker,
    async (page) => {
      await drawSlotArms(page);
      const crankPin = await joint(page, 'B');
      await page.mouse.click(crankPin.x, crankPin.y);
      await page
        .locator('app-edit-panel segmented-block')
        .getByRole('button', { name: 'Prismatic' })
        .click();
      const a = await joint(page, 'C');
      const b = await joint(page, 'D');
      const from = await joint(page, 'B');
      const to = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const frames = filmstrip(page, out + '/prismatic-drop', {
        x: 330,
        y: 175,
        width: 690,
        height: 475,
      });
      await frames.during(65, 10, 'drop', () => drag(page, from, to));
      assert.deepEqual((await state(page)).pin, { rotates: false, carrier: 'CD' });
      await assist(page).click();
      await step(page, 4).click();
      assert.deepEqual((await state(page)).pin, { rotates: true, carrier: 'CD' });

      await undo(page).click();
      await step(page, 3).click();
      assert.deepEqual((await state(page)).pin, { rotates: false, carrier: 'CD' });
    }
  );
} finally {
  await browser.close();
  await writeFile(out + '/report.json', JSON.stringify({ results, pageErrors }, null, 2));
}

assert.ok(
  results.every(({ passed }) => passed),
  'every rocker recovery scenario passes'
);
assert.deepEqual(pageErrors, [], 'no uncaught page errors');
