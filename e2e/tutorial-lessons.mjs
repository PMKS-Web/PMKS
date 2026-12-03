import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const base = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const out = 'artifacts/tutorial-lessons';
const browser = await chromium.launch();
const checks = [];
const errors = [];
const check = (name, result) => {
  checks.push({ name, passed: Boolean(result) });
  console.log(`${result ? 'PASS' : 'FAIL'}  ${name}`);
  assert.ok(result, name);
};

function watch(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/ERR_|favicon|fonts\./.test(message.text())) {
      errors.push(`${message.text()} ${message.location().url}`);
    }
  });
}

async function openCatalog(page) {
  await page.getByRole('button', { name: 'Project menu', exact: true }).click();
  await page.locator('#tutorialButton').click();
}

async function jointCenter(page, id) {
  const box = await page.locator(`#joint_${id}`).boundingBox();
  assert.ok(box, `joint ${id} is visible`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function crossheadRecovery(page, guided, step) {
  if (step === 3) {
    const tip = await jointCenter(page, 'B');
    await page.mouse.click(tip.x, tip.y, { button: 'right' });
    await page.locator('#contextMenu').getByText('Cylinder', { exact: true }).click();
    await page.mouse.move(tip.x - 215, tip.y, { steps: 10 });
    await page.mouse.click(tip.x - 215, tip.y);
    const misplaced = guided.getByText(/cylinder is attached to the wrong joint/i);
    await misplaced.waitFor();
    check(
      'a cylinder on the press-head tip offers recovery without a duplicate',
      !(await guided.locator('.doItButton').isVisible())
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await misplaced.waitFor({ state: 'hidden' });
  }

  if (step === 7) {
    const center = await jointCenter(page, 'A');
    await page.mouse.click(center.x, center.y);
    const grounded = page
      .locator('app-edit-panel toggle-block')
      .filter({ hasText: 'Grounded' })
      .getByRole('switch');
    await grounded.click();
    const stopped = guided.getByText(/press head needs to move.*Turn off Grounded for joint A/i);
    await stopped.waitFor();
    check(
      'an accidentally grounded press head names the joint to unground',
      !(await guided.locator('.doItButton').isVisible())
    );
    await grounded.click();
    await stopped.waitFor({ state: 'hidden' });
  }
}

async function captureBuild(context, guided, id) {
  const query = await guided.evaluate((node) =>
    ng.getComponent(node).urlGeneration.generateUrlQuery()
  );
  const picture = await context.newPage();
  await picture.setViewportSize({ width: 960, height: 720 });
  try {
    await picture.goto(`${base}/?${query}`, { waitUntil: 'domcontentloaded' });
    await waitForReady(picture);
    await picture.addStyleTag({
      content:
        '.gridLineMinor, .gridLineMajor, #axes, #axes_numbers, app-top-bar, app-bottombar,' +
        ' app-left-tabs, app-right-panel, app-playback-bar, app-view-controls { display: none !important }',
    });
    await picture.evaluate(() =>
      ng.getComponent(document.querySelector('app-new-grid')).svgGrid.scaleToFitLinkage()
    );
    await picture.mouse.move(4, 4);
    await picture.waitForTimeout(500);
    await picture.screenshot({ path: `${out}/${id}.png` });
    await writeFile(`${out}/${id}.url.txt`, `${base}/?${query}\n`);
  } finally {
    await picture.close();
  }
}

try {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await startQuiet(desktop);
  const page = await desktop.newPage();
  watch(page);
  const film = filmstrip(page, out);
  const panel = page.locator('app-tutorial-lessons');
  const guided = page.locator('app-tutorial-panel');
  const choose = (title) =>
    panel.getByRole('button', { name: new RegExp(`^${title}`, 'i') }).click();
  const clear = page.getByRole('button', { name: 'Clear and Start', exact: true });
  const drawing = () =>
    page.evaluate(() => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return grid.mechanismSrv.joints.map(({ id, x, y }) => [id, x, y]);
    });

  await page.goto(`${base}?${TEMPLATE_LINKAGES.Four_Bar}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  const before = await drawing();
  assert.ok(before.length > 0);
  await film.during(35, 10, 'open', () => openCatalog(page));
  check(
    'opening Tutorials keeps the drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  check(
    'the catalog shows five builds and their step counts',
    (await panel.locator('.buildChoice').count()) === 5 &&
      (await panel.getByText(/\d+ steps/).count()) === 5 &&
      (await panel.getByText('Start Here').count()) === 1
  );
  check(
    'the heading receives focus',
    await panel
      .getByRole('heading', { name: 'Guided Builds' })
      .evaluate((node) => node === document.activeElement)
  );
  await page.screenshot({ path: `${out}/catalog-desktop.png` });

  await choose('Build a Four-Bar');
  await clear.waitFor();
  await page.screenshot({ path: `${out}/clear-dialog.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await clear.waitFor({ state: 'hidden' });
  check(
    'Cancel leaves the catalog and the drawing in place',
    (await panel.isVisible()) && JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  await choose('Build a Four-Bar');
  await clear.click();
  await guided.waitFor();
  check(
    'four-bar starts on the empty grid with five steps',
    (await drawing()).length === 0 && (await guided.locator('.stepBar').count()) === 5
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await guided.waitFor({ state: 'hidden' });
  check(
    'Undo restores the pre-tutorial drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );

  // The returning reader chooses the same four-bar from the catalog.
  await openCatalog(page);
  await choose('Build a Four-Bar');
  await clear.click();
  await guided.waitFor();

  for (const [id, title] of [
    ['four-bar', 'Build a Four-Bar'],
    ['crosshead', 'Build a Hydraulic Crosshead'],
    ['slider', 'Build a Slider-Crank'],
    ['cylinder', 'Build a Cylinder-Driven Rocker'],
    ['slot', 'Build a Pin-in-Slot Rocker'],
  ]) {
    if (id !== 'four-bar') {
      await choose(title);
      await clear.click();
      await guided.waitFor();
    }
    check(title + ' begins on a bare grid', (await drawing()).length === 0);
    const count = await guided.locator('.stepBar').count();
    for (let n = 1; n <= count; n++) {
      assert.equal(await guided.locator('.stepBar.here').getAttribute('aria-label'), 'Step ' + n);
      if (id === 'crosshead' && n === 2) {
        await page.evaluate(() => {
          const grid = ng.getComponent(document.querySelector('app-new-grid'));
          grid.mechanismSrv.activeObjService.updateSelectedObj(grid.mechanismSrv.links[0]);
          grid.mechanismSrv.addJointAtCOM();
          ng.applyChanges(grid);
        });
        check(
          'the press head waits for its third joint to reach the opposite side',
          (await guided.locator('.doItButton').isVisible()) && (await drawing()).length === 3
        );
      }
      if (id === 'crosshead') await crossheadRecovery(page, guided, n);
      if (n === count && process.env.PMKS_CAPTURE_TUTORIAL_STILLS === '1') {
        await captureBuild(desktop, guided, id);
      }
      await guided.locator('.doItButton').click();
      if (n < count) await guided.locator('.nextButton').click();
    }
    await guided.locator('.doneCard').waitFor();
    check(
      title + ' finishes on a measured joint velocity',
      /cm\/s/.test(await guided.locator('.doneLine').innerText())
    );
    if (id === 'crosshead') {
      check(
        'the cylinder has a grounded welded frame and a welded press head',
        await page.evaluate(() => {
          const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
          const [cylinder] = m.sealedStructures();
          return (
            cylinder.seal.input &&
            cylinder.mountA.ground &&
            cylinder.mountA.isWelded &&
            cylinder.mountB.isWelded &&
            m.oneValidMechanismExists()
          );
        })
      );
      await page.screenshot({
        path: out + '/crosshead-complete.png',
        style: 'app-notification-stack { visibility: hidden }',
      });
    }
    await guided.getByRole('button', { name: 'Guided Builds' }).click();
    check(
      title + ' is marked Completed',
      await panel.getByRole('button', { name: new RegExp(`^${title}.*Completed`, 'i') }).isVisible()
    );
  }
  await page.screenshot({ path: out + '/catalog-completed.png' });

  await panel.getByRole('button', { name: 'Close tutorials' }).click();
  await openCatalog(page);
  await choose('Build a Slider-Crank');
  await clear.click();
  await guided.waitFor();
  const setup = await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const m = grid.mechanismSrv;
    m.addBar({ x: -5, y: -4 }, { x: -4, y: -4 });
    const crank = m.addBar({ x: -2, y: 0 }, { x: -2, y: 1 });
    const coupler = m.addBarFrom(crank.joints[1], { x: 2, y: 0 });
    const [base, tip] = crank.joints;
    const slider = coupler.joints.find((joint) => joint !== tip);
    for (const joint of [base, slider]) {
      m.activeObjService.updateSelectedObj(joint);
      m.toggleGround();
    }
    ng.getComponent(
      document.querySelector('app-tutorial-panel')
    ).tutorial.construction.jointTypes.set(slider, 'prismatic');
    ng.applyChanges(grid);
    return { slider: slider.id };
  });
  await guided.getByRole('button', { name: 'Step 5', exact: true }).click();
  check(
    'a slider build follows the connected crank even when another bar was drawn first',
    (await guided.locator('.stepTitle').innerText()).includes(`Joint ${setup.slider}`)
  );
  await guided.locator('.doItButton').click();
  await guided.locator('.nextButton').click();
  check(
    'assistance changes a grounded Prismatic joint to Pin-in-slot',
    await page.evaluate((id) => {
      const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
      const joint = m.joints.find((part) => part.id === id);
      return joint.rotates && joint.ground && Math.abs(joint.slotAngle) < 0.01;
    }, setup.slider)
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await guided.waitFor();
  check(
    'a reload resumes the slider-crank on step six',
    /Step 6 of 7/.test(await guided.locator('.cardLead').innerText())
  );

  await openCatalog(page);
  await choose('Build a Cylinder-Driven Rocker');
  await clear.click();
  await guided.locator('.doItButton').click();
  await guided.locator('.nextButton').click();
  const freeEnd = await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const m = grid.mechanismSrv;
    const rockerEnd = m.links[0].joints[1];
    m.createCylinderFrom(
      rockerEnd,
      { x: rockerEnd.x + 4, y: rockerEnd.y - 1.5 },
      undefined,
      rockerEnd
    );
    ng.applyChanges(grid);
    return m.sealedStructures()[0].mountB.id;
  });
  await guided.locator('.nextButton').click();
  await guided.locator('.doItButton').click();
  await guided.locator('.nextButton').click();
  check(
    'a rocker with its barrel attached targets the free rod joint for grounding',
    (await guided.locator('.stepTitle').innerText()).includes(`Joint ${freeEnd}`)
  );

  const firstVisit = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const fresh = await firstVisit.newPage();
  await fresh.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(fresh);
  await openCatalog(fresh);
  check(
    'the first-visit offer is hidden while the catalog is open',
    !(await fresh.getByRole('button', { name: 'Start Tutorial' }).isVisible())
  );
  await fresh.getByRole('button', { name: 'Close tutorials' }).click();
  await fresh.getByRole('button', { name: 'Start Tutorial' }).click();
  check(
    'Start Tutorial goes directly to the five-step four-bar',
    (await fresh.locator('app-tutorial-panel .stepBar').count()) === 5
  );

  const firstGuide = fresh.locator('app-tutorial-panel');
  const firstAssist = firstGuide.getByRole('button', { name: 'Do This Step For Me' });
  const firstNext = firstGuide.getByRole('button', { name: 'Next Step', exact: true });
  for (let n = 0; n < 3; n++) {
    await firstAssist.click();
    await firstNext.click();
  }
  await fresh.locator('.tutorialRing').first().waitFor();
  await openCatalog(fresh);
  await fresh.getByRole('heading', { name: 'Guided Builds' }).waitFor();
  check(
    'the catalog hides the previous step highlight',
    (await fresh.locator('.tutorialRing').count()) === 0
  );
  await fresh.getByRole('button', { name: 'Close tutorials' }).click();
  await fresh.locator('.tutorialRing').first().waitFor();

  await fresh.getByRole('button', { name: 'Project menu', exact: true }).click();
  await fresh.waitForFunction(() => document.querySelectorAll('#templatesButton').length === 1);
  await fresh.getByRole('button', { name: 'Mechanism Library', exact: true }).click();
  await fresh.getByRole('button', { name: 'Close the library', exact: true }).click();
  check(
    'closing the library without loading leaves the current tutorial open',
    await firstGuide.isVisible()
  );
  await firstAssist.click();
  await firstNext.click();
  await firstAssist.click();
  await firstGuide.locator('.doneCard').waitFor();
  const undoFilm = filmstrip(fresh, `${out}/completion-undo`, {
    x: 1060,
    y: 58,
    width: 380,
    height: 530,
  });
  await undoFilm.during(35, 8, 'undo', () =>
    fresh.getByRole('button', { name: 'Undo', exact: true }).click()
  );
  check(
    'Undo after completion removes the old reading and restores the input step',
    !(await firstGuide.locator('.doneCard').isVisible()) &&
      /Step 4 of 5/.test(await firstGuide.locator('.cardLead').innerText())
  );
  await fresh.getByRole('button', { name: 'Redo', exact: true }).click();
  await firstNext.click();
  check(
    'Redo restores the input and still asks for a fresh velocity reading',
    !(await firstGuide.locator('.doneCard').isVisible()) &&
      /Step 5 of 5/.test(await firstGuide.locator('.cardLead').innerText())
  );

  const phone = await browser.newContext({
    viewport: { width: 390, height: 650 },
    isMobile: true,
    hasTouch: true,
  });
  await startQuiet(phone);
  const mobile = await phone.newPage();
  await mobile.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(mobile);
  await openCatalog(mobile);
  await mobile.waitForFunction(() => document.activeElement?.id === 'lesson-panel-title');
  await mobile.screenshot({ path: `${out}/catalog-mobile.png`, animations: 'disabled' });
  await mobile.getByRole('button', { name: /^Build a Slider-Crank/ }).click();
  check(
    'touch build instructions say Press and hold',
    /Press and hold/.test(await mobile.locator('.stepText').innerText())
  );
  check('the builds reported no browser errors', errors.length === 0);
} finally {
  await browser.close();
  await mkdir(out, { recursive: true });
  await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2));
}
