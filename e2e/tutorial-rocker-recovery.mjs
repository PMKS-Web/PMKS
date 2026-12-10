/**
 * Guard the cylinder and slot builds during canvas gestures, and check that
 * drawings from earlier versions can still recover.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/tutorial-rocker-recovery.mjs
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { inAngular, onGrid } from './in-angular.mjs';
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
const cylinderRocker = /^Cylinder-Powered Link/;
const slotRocker = /^Link with a Slot/;
const results = [];
const pageErrors = [];

const guide = (page) => page.locator('app-tutorial-panel');
const assist = (page) => guide(page).getByRole('button', { name: 'Do This Step For Me' });
async function completeAssist(page) {
  await assist(page).click();
  await guide(page).locator('.tutorialCard.assisting').waitFor({ state: 'hidden' });
}

const warning = (page) => guide(page).locator('.warnHint').first();
const step = (page, n) => guide(page).getByRole('button', { name: 'Step ' + n, exact: true });
const undo = (page) => page.getByRole('button', { name: 'Undo', exact: true });
const currentStep = (page, n) => step(page, n).and(guide(page).locator('[aria-current="step"]'));

async function next(page, n) {
  await guide(page).getByRole('button', { name: 'Next Step', exact: true }).click();
  await currentStep(page, n).waitFor();
}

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
  await currentStep(page, 1).waitFor();
}

async function canvasMenu(page, at) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  const menu = page.locator('#contextMenu');
  await menu.waitFor();
  return menu;
}

const menuTool = (menu, label) =>
  menu.locator('.cm-row').filter({
    has: menu.page().locator('.cm-row__label').getByText(label, { exact: true }),
  });

async function openCanvasTool(page, at, label) {
  await menuTool(await canvasMenu(page, at), label).click();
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
  await next(page, 2);
  await waitForReady(page);
}

async function drawSlotArms(page) {
  await drawCrank(page);
  await place(page, armBase, armEnd);
  await next(page, 3);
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
    'The cylinder belongs on the named joint, with Undo recovery for an older drawing',
    cylinderRocker,
    async (page) => {
      await drawCrank(page);
      const pin = await joint(page, 'B');
      const wrong = menuTool(await canvasMenu(page, cylinderBase), 'Cylinder');
      assert.ok(await wrong.isDisabled());
      await page.keyboard.press('Escape');
      assert.equal((await state(page)).cylinders, 0);
      assert.match(
        await guide(page).locator('.stepText').innerText(),
        /Attach a cylinder to Joint B/
      );

      // A drawing already in progress can have a free cylinder from the earlier tutorial.
      await onGrid(
        page,
        ({ mechanismSrv, svgGrid }, { base, pin }) => {
          mechanismSrv.createCylinderFromGesture(
            { at: svgGrid.screenToModelFromXY(base.x, base.y) },
            { at: svgGrid.screenToModelFromXY(pin.x - 45, pin.y - 10) }
          );
        },
        { base: cylinderBase, pin }
      );
      assert.match(await warning(page).innerText(), /separate from the link.*Delete Cylinder/);
      assert.equal((await state(page)).cylinders, 1);
      assert.equal(await assist(page).isVisible(), false);
      await undo(page).click();
      await assist(page).waitFor();
      assert.equal((await state(page)).cylinders, 0);

      await place(page, await joint(page, 'B'), cylinderBase, 'Cylinder');
      await next(page, 3);
      assert.equal((await state(page)).cylinders, 1);
      await completeAssist(page);
      await next(page, 4);
      const drive = await page
        .locator('app-new-grid')
        .evaluate((host) => ng.getComponent(host).mechanismSrv.sealedStructures()[0].seal.name);
      assert.equal(
        await guide(page).locator('[data-task-kind="input"] .stepText').innerText(),
        'Turn on Driven Input for Joint ' + drive + '.'
      );
      await completeAssist(page);
      const nextButton = guide(page).getByRole('button', { name: 'Next Step', exact: true });
      await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
      await nextButton.click();
      await guide(page).getByRole('heading', { name: 'Tutorial Complete' }).waitFor();
    }
  );

  await check('Assistance clears the pending cylinder preview', cylinderRocker, async (page) => {
    await drawCrank(page);
    await openCanvasTool(page, await joint(page, 'B'), 'Cylinder');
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
    await next(page, 3);
  });

  await check(
    'A joint can move without skipping the cylinder attachment step',
    cylinderRocker,
    async (page) => {
      await drawCrank(page);
      const before = await joint(page, 'B');
      const frames = filmstrip(page, out + '/held-drag', {
        x: 470,
        y: 205,
        width: 620,
        height: 410,
      });
      await frames.during(55, 10, 'move-before-attaching', async () => {
        await drag(page, before, { x: before.x + 85, y: before.y + 55 });
      });
      const after = await joint(page, 'B');
      assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 20);
      assert.ok(await currentStep(page, 2).isVisible());
      await completeAssist(page);
      assert.equal((await state(page)).cylinders, 1);
    }
  );

  await check(
    'Completed steps keep the menu visible and allow physical link drags',
    cylinderRocker,
    async (page) => {
      await place(page, crankBase, crankEnd);
      const menu = await canvasMenu(page, cylinderBase);
      assert.ok(await menuTool(menu, 'Link').isDisabled());
      assert.ok(await menuTool(menu, 'Cylinder').isDisabled());
      await page.keyboard.press('Escape');
      await next(page, 2);
      const a = await joint(page, 'A');
      const b = await joint(page, 'B');
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const frames = filmstrip(page, out + '/link-drag');
      await frames.during(55, 10, 'move-link', () =>
        drag(page, middle, { x: middle.x + 75, y: middle.y + 45 })
      );
      const movedA = await joint(page, 'A');
      const movedB = await joint(page, 'B');
      assert.ok(movedA.x - a.x > 35 && movedB.x - b.x > 35);
      assert.ok(await currentStep(page, 2).isVisible());
      assert.equal((await state(page)).links, 1);
    }
  );

  await check(
    'A guided Pin-in-slot slides without detaching from its carrier',
    slotRocker,
    async (page) => {
      await drawSlotArms(page);
      await completeAssist(page);
      await next(page, 4);
      const a = await joint(page, 'C');
      const b = await joint(page, 'D');
      const pin = await joint(page, 'B');
      const target = { x: a.x + 0.35 * (b.x - a.x), y: a.y + 0.35 * (b.y - a.y) };
      const frames = filmstrip(page, out + '/guided-slot');
      await frames.during(55, 10, 'slide', () =>
        drag(page, pin, { x: target.x + 30, y: target.y - 70 })
      );
      const moved = await joint(page, 'B');
      const distance =
        Math.abs((moved.x - a.x) * (b.y - a.y) - (moved.y - a.y) * (b.x - a.x)) /
        Math.hypot(b.x - a.x, b.y - a.y);
      assert.ok(Math.hypot(moved.x - pin.x, moved.y - pin.y) > 20);
      assert.ok(distance < 2);
      assert.deepEqual((await state(page)).pin, { rotates: true, carrier: 'CD' });
      assert.ok(await currentStep(page, 4).isVisible());
    }
  );

  await check(
    'The slot step blocks an endpoint merge and supports recovery for an older drawing',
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
      assert.ok(
        Math.hypot((await joint(page, 'B')).x - from.x, (await joint(page, 'B')).y - from.y) < 1
      );
      assert.ok(!(await warning(page).isVisible()));
      assert.equal((await state(page)).links, 2);

      await frames.during(65, 10, 'move-on-grid', () =>
        drag(page, from, { x: from.x + 15, y: from.y - 95 })
      );
      const moved = await joint(page, 'B');
      assert.ok(Math.hypot(moved.x - from.x, moved.y - from.y) > 20);
      assert.ok(await currentStep(page, 3).isVisible());
      assert.equal((await state(page)).pin.carrier, undefined);
      await undo(page).click();

      // Simulate an endpoint merge made before tutorial restrictions were enabled.
      await onGrid(page, ({ mechanismSrv }) => {
        const source = mechanismSrv.joints.find(({ id }) => id === 'B');
        const target = mechanismSrv.joints.find(({ id }) => id === 'D');
        mechanismSrv.mergeJoints(source, target);
        mechanismSrv.updateMechanism(true);
      });
      assert.match(
        await warning(page).innerText(),
        /share an end joint.*Undo until they are separate/
      );
      assert.equal((await state(page)).links, 2);
      assert.equal(await assist(page).isVisible(), false);
      await undo(page).click();
      await step(page, 3).click();
      await currentStep(page, 3).waitFor();
      assert.equal((await state(page)).links, 2);
      assert.match(await guide(page).locator('.stepTitle').innerText(), /Place Joint B in a Slot/);
    }
  );

  await check(
    'Assistance changes a Prismatic joint on the correct arm to Pin-in-slot',
    slotRocker,
    async (page) => {
      await drawSlotArms(page);
      // A previously saved attempt can reach the slot step with the wrong joint type.
      await inAngular(page, () => {
        const { tutorial } = ng.getComponent(document.querySelector('app-tutorial-panel'));
        const pin = tutorial.mechanism.joints.find(({ id }) => id === 'B');
        tutorial.construction.jointTypes.set(pin, 'prismatic');
      });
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
      await completeAssist(page);
      await next(page, 4);
      assert.deepEqual((await state(page)).pin, { rotates: true, carrier: 'CD' });

      await undo(page).click();
      await currentStep(page, 3).waitFor();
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
