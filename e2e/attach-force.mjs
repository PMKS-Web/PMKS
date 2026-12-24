/**
 * Attaching a force from a joint, and taking hold of the arrow afterward
 * (issues #444 and #449).
 *
 *   - a joint on one link offers Force, in the Edit panel and on its menu, and
 *     the load lands on the joint in one undo step;
 *   - its base then drags off the joint, and Undo and Redo restore the point
 *     and the link it acts on;
 *   - a joint two links share, or a grounded one, grays both, in the same words;
 *   - in an analysis mode the menu row works at the start pose and nowhere else;
 *   - a new force is selected with its magnitude ready to type, however it was
 *     made, and Undo straight afterward takes the force back;
 *   - an arrow lying along its link has a light edge in every drawing style, is
 *     taken by a press beside its shaft, and leaves the joint under it alone.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/attach-force.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync } from 'node:fs';
import { waitForReady } from './app-ready.mjs';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';
import { onGrid } from './in-angular.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/attach-force';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const results = [];
const errors = [];
const check = (what, ok, detail) => {
  results.push(!!ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

/** The crane with its library load taken off, so every force is one made here. */
async function openCrane(options) {
  const page = await browser.newPage(options);
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto(`${BASE}/?${payloads['Derrick_Crane']}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await onGrid(page, (g) => g.mechanismSrv.deleteForce(g.mechanismSrv.forces[0]));
  return page;
}

const state = (page) =>
  page.evaluate(() => {
    const g = ng.getComponent(document.querySelector('app-new-grid'));
    const force = g.mechanismSrv.forces[0];
    const field = document.activeElement;
    return {
      forces: g.mechanismSrv.forces.length,
      at: force && [force.startCoord.x, force.startCoord.y],
      end: force && [force.endCoord.x, force.endCoord.y],
      mag: force?.mag,
      link: force?.link.id,
      type: g.activeObjService.objType,
      joint: g.activeObjService.selectedJoint?.id,
      focused: field?.getAttribute('data-field') ?? null,
      picked: field?.value?.slice(field.selectionStart, field.selectionEnd),
      value: field?.value,
    };
  });
const jointAt = (page, id) =>
  page.evaluate((jointId) => {
    const g = ng.getComponent(document.querySelector('app-new-grid'));
    const joint = g.mechanismSrv.joints.find((one) => one.id === jointId);
    return [joint.x, joint.y];
  }, id);
const toScreen = (page, [x, y]) =>
  page.evaluate(
    ([modelX, modelY]) => {
      const m = document.querySelector('#linkHolder').getScreenCTM();
      return { x: modelX * m.a + modelY * m.c + m.e, y: modelX * m.b + modelY * m.d + m.f };
    },
    [x, y]
  );
const press = async (page, id, button = 'left') => {
  const at = await toScreen(page, await jointAt(page, id));
  await page.mouse.click(at.x, at.y, { button });
  await page.waitForTimeout(350);
};
const panelForce = (page) => page.getByRole('button', { name: 'Add Force', exact: true });
const menuForce = (page) =>
  page.locator('#contextMenu .cm-row', {
    has: page.locator('.cm-row__label', { hasText: /^Force$/ }),
  });
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const redoKey = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y';
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;

try {
  const page = await openCrane({ viewport: { width: 1500, height: 950 } });
  const hook = await jointAt(page, 'T');

  // --- the panel's button -------------------------------------------------
  await press(page, 'T');
  check('the free end T offers Force in the panel', await panelForce(page).isEnabled());
  await page.screenshot({ path: `${OUT}/1-joint-panel.png` });
  await panelForce(page).click();
  await page.waitForTimeout(400);
  let now = await state(page);
  check('it lands on T, on the boom', now.forces === 1 && near(now.at, hook), now);
  check('it is selected, with its magnitude ready to type', isReady(now), now);
  await page.screenshot({ path: `${OUT}/2-magnitude-focused.png` });
  await page.keyboard.press(undoKey);
  await page.waitForTimeout(500);
  check('Undo before typing takes the force back, in one step', (await state(page)).forces === 0);

  // --- by keyboard: the Enter that pressed the button is still down --------
  await press(page, 'T');
  await panelForce(page).focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(200);
  now = await state(page);
  check('pressed with Enter, the magnitude keeps the focus', isReady(now), now);
  await page.keyboard.type('147');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  now = await state(page);
  check('and 147 then Enter is the load', now.mag === 147 && now.focused === null, now);

  // --- the arrow along the boom -------------------------------------------
  const foot = await jointAt(page, 'O');
  for (const style of ['standard', 'fine', 'schematic']) {
    await onGrid(
      page,
      (g, { style, hook, foot }) => {
        const f = g.mechanismSrv.forces[0];
        const reach = Math.hypot(f.endCoord.x - f.startCoord.x, f.endCoord.y - f.startCoord.y);
        const length = Math.hypot(foot[0] - hook[0], foot[1] - hook[1]);
        f.moveDirectionHandle({
          x: hook[0] + ((foot[0] - hook[0]) * reach) / length,
          y: hook[1] + ((foot[1] - hook[1]) * reach) / length,
        });
        // The default navy, along a navy boom: the pair the edge is there for.
        f.color = '';
        g.settings.drawingStyle.next(style);
      },
      { style, hook, foot }
    );
    await page.mouse.click(1000, 150);
    await page.mouse.move(1000, 170);
    await page.waitForTimeout(300);
    const t = await toScreen(page, hook);
    await page.screenshot({
      path: `${OUT}/3-along-the-boom-${style}.png`,
      clip: { x: t.x - 200, y: t.y - 130, width: 400, height: 300 },
    });
    const drawn = await page.evaluate(() => {
      const halo = document.querySelector('.forceHalo path');
      const line = document.querySelector('.forceLine');
      // The token as this page resolves it, spelled the way a stroke is.
      const swatch = halo.parentNode.appendChild(halo.cloneNode());
      swatch.style.stroke = 'var(--canvas-halo)';
      const token = getComputedStyle(swatch).stroke;
      swatch.remove();
      return {
        token,
        halo: getComputedStyle(halo).stroke,
        wider: halo.getAttribute('stroke-width') / line.getAttribute('stroke-width'),
      };
    });
    check(
      `${style}: a light edge shows around the shaft`,
      drawn.token !== 'none' && drawn.halo === drawn.token && drawn.wider > 1.2,
      drawn
    );
  }
  await onGrid(page, (g) => g.settings.drawingStyle.next('standard'));
  now = await state(page);
  const [tail, head] = [await toScreen(page, now.at), await toScreen(page, now.end)];
  const long = Math.hypot(head.x - tail.x, head.y - tail.y);
  const beside = {
    x: (tail.x + head.x) / 2 - ((head.y - tail.y) / long) * 9,
    y: (tail.y + head.y) / 2 + ((head.x - tail.x) / long) * 9,
  };
  await page.mouse.click(beside.x, beside.y);
  await page.waitForTimeout(300);
  now = await state(page);
  check('a press 9 px beside the shaft takes the force, not the link', now.type === 'Force', now);
  check('and does not take focus into its fields', now.focused === null, now);
  await page.mouse.click(1000, 150);
  await press(page, 'T');
  now = await state(page);
  check('a press on T, under the arrow, takes the joint', now.type === 'Joint', now);

  // --- the menu's row -----------------------------------------------------
  await onGrid(page, (g) => g.mechanismSrv.deleteForce(g.mechanismSrv.forces[0]));
  await press(page, 'T', 'right');
  await page.screenshot({ path: `${OUT}/4-joint-menu.png` });
  await menuForce(page).click();
  await page.waitForTimeout(500);
  now = await state(page);
  check('the menu row does the same as the button', near(now.at ?? [], hook) && isReady(now), now);

  // --- its base dragged off T, then undone and redone ----------------------
  const attached = now;
  const base = await toScreen(page, hook);
  const inward = await toScreen(page, [(hook[0] + foot[0]) / 2, (hook[1] + foot[1]) / 2]);
  // A quarter of the way down the boom, clear of T and of C.
  const drop = { x: (base.x + inward.x) / 2, y: (base.y + inward.y) / 2 };
  await page.mouse.move(base.x, base.y);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 10 });
  await page.screenshot({ path: `${OUT}/5-base-dragged.png` });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const dragged = await state(page);
  const landed = await toScreen(page, dragged.at);
  check(
    'the base of the selected force drags off T, along the boom',
    Math.hypot(landed.x - drop.x, landed.y - drop.y) < 6 &&
      dragged.link === attached.link &&
      near(await jointAt(page, 'T'), hook),
    { dragged, landed, drop }
  );
  await page.keyboard.press(undoKey);
  await page.waitForTimeout(500);
  now = await state(page);
  check('Undo puts it back on T, on the same link', sameForce(now, attached), { now, attached });
  await page.keyboard.press(redoKey);
  await page.waitForTimeout(500);
  now = await state(page);
  check('Redo puts it back where it was dropped', sameForce(now, dragged), { now, dragged });
  await onGrid(page, (g) => g.mechanismSrv.deleteForce(g.mechanismSrv.forces[0]));

  // --- refused, in the same words -----------------------------------------
  for (const [id, why] of [
    ['C', 'Several links meet here — select the link to attach a force.'],
    ['O', 'This joint is grounded — select its link to attach a force.'],
  ]) {
    await press(page, id);
    const button = panelForce(page);
    check(
      `${id}: the panel grays Force and says why`,
      (await button.isDisabled()) && (await button.getAttribute('aria-description')) === why,
      await button.getAttribute('aria-description')
    );
    await press(page, id, 'right');
    const row = menuForce(page);
    const said = await row.evaluate((node) => node.closest('[title]')?.title ?? node.outerHTML);
    check(
      `${id}: the menu grays it too`,
      (await row.getAttribute('aria-disabled')) === 'true' || (await row.isDisabled()),
      said
    );
    await page.screenshot({ path: `${OUT}/6-refused-${id}.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }

  // --- the aiming gesture from a link's menu -------------------------------
  const c = await jointAt(page, 'C');
  const mid = await toScreen(page, [(c[0] + hook[0]) / 2, (c[1] + hook[1]) / 2]);
  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  await page.waitForTimeout(400);
  await menuForce(page).click();
  await page.mouse.move(mid.x + 90, mid.y - 90, { steps: 8 });
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(400);
  now = await state(page);
  check(
    'a force aimed on the canvas is selected and ready too',
    now.forces === 1 && isReady(now),
    now
  );
  await page.screenshot({ path: `${OUT}/7-aimed.png` });
  await onGrid(page, (g) => g.mechanismSrv.deleteForce(g.mechanismSrv.forces[0]));

  // --- an analysis mode ----------------------------------------------------
  await page.locator('.tabButton', { hasText: 'Kinematic' }).click();
  await page.waitForTimeout(900);
  await press(page, 'T', 'right');
  await menuForce(page).click();
  await page.waitForTimeout(500);
  now = await state(page);
  check(
    'in Kinematic Analysis the row adds the force and keeps T graphed',
    now.forces === 1 && near(now.at, hook) && now.type === 'Joint' && now.joint === 'T',
    now
  );
  await onGrid(page, (g) => {
    g.mechanismSrv.deleteForce(g.mechanismSrv.forces[0]);
    g.mechanismSrv.animate(20, false);
  });
  await page.waitForTimeout(300);
  await press(page, 'T', 'right');
  check(
    'mid-cycle there it is grayed',
    (await menuForce(page).getAttribute('aria-disabled')) === 'true' ||
      (await menuForce(page).isDisabled())
  );
  await page.close();

  // --- a phone: selected, but no keyboard over the drawing ------------------
  const phone = await openCrane({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await onGrid(phone, (g) => {
    g.activeObjService.updateSelectedObj(g.mechanismSrv.joints.find((one) => one.id === 'T'));
    g.tabService.sheetExpanded.set(true);
  });
  await phone.waitForTimeout(600);
  await phone.screenshot({ path: `${OUT}/8-phone-joint.png` });
  await panelForce(phone).tap();
  await phone.waitForTimeout(600);
  now = await state(phone);
  check(
    'on a phone the force is selected and the keyboard stays down',
    now.forces === 1 && now.type === 'Force' && now.focused === null,
    now
  );
  await phone.screenshot({ path: `${OUT}/9-phone-force.png` });

  check('nothing threw', errors.length === 0, errors.slice(0, 2));
} finally {
  await browser.close();
}
process.exitCode = results.every(Boolean) ? 0 : 1;

/** The new force is selected and its whole magnitude is, so the next key replaces it. */
function isReady(now) {
  return (
    now.type === 'Force' &&
    now.focused === 'force-magnitude' &&
    !!now.value &&
    now.picked === now.value
  );
}

/** One force, at the same point and pointing the same way, on the same link. */
function sameForce(now, then) {
  // An undo entry is a URL, which rounds: a thousandth is far below a pixel.
  const close = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  return (
    now.forces === 1 && now.link === then.link && close(now.at, then.at) && close(now.end, then.end)
  );
}
