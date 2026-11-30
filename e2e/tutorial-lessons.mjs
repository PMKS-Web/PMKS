import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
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

async function openMenu(page) {
  await page.getByRole('button', { name: 'Project menu', exact: true }).click();
  return page.locator('#tutorialButton');
}

function watch(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/ERR_|favicon|fonts\./.test(message.text())) {
      errors.push(message.text());
    }
  });
}

try {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await startQuiet(desktop);
  const page = await desktop.newPage();
  watch(page);
  const film = filmstrip(page, out);
  const panel = page.locator('app-tutorial-lessons');
  const button = (name) => panel.getByRole('button', { name });
  const choose = (title) => button(new RegExp(`^${title}`)).click();
  const drawing = () =>
    page.evaluate(() => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return grid.mechanismSrv.joints.map(({ id, x, y }) => [id, x, y]);
    });

  await page.goto(`${base}?${TEMPLATE_LINKAGES.Four_Bar}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  const before = await drawing();
  assert.ok(before.length > 0);
  const menuItem = await openMenu(page);
  await film.during(35, 8, 'open', () => menuItem.click());
  check(
    'opening Tutorials leaves the current drawing in place',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  check(
    'only the five guided builds are offered',
    (await panel.locator('.buildChoice').count()) === 5 &&
      !(await panel.getByText('Lessons by mode').count())
  );
  check(
    'keyboard focus enters the tutorial at its heading',
    await panel
      .getByRole('heading', { name: 'Guided builds' })
      .evaluate((node) => node === document.activeElement)
  );
  await page.screenshot({ path: `${out}/catalog-desktop.png` });

  await choose('Build a four-bar');
  const guided = page.locator('app-tutorial-panel');
  await guided.waitFor();
  check(
    'the four-bar uses its original five-step card',
    (await guided.locator('.stepBar').count()) === 5
  );
  check('the guided build opens on a bare grid', (await drawing()).length === 0);
  check(
    'the practice Undo stack does not contain the original drawing',
    await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled()
  );
  await guided.getByRole('button', { name: 'Do This Step For Me' }).click();
  await waitForReady(page);
  check('the practice build draws its first link', (await drawing()).length === 2);
  await guided.getByRole('button', { name: 'Guided builds' }).click();
  await choose('Resume guided four-bar');
  check('returning through Guided builds resumes the drawing', (await drawing()).length === 2);
  await guided.getByRole('button', { name: 'Close tutorial' }).click();
  check(
    'the exit dialog offers two drawing choices',
    (await page.locator('app-tutorial-exit [mat-dialog-actions] button').count()) === 2
  );
  await page.screenshot({ path: out + '/exit-dialog.png', animations: 'disabled' });
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Keep practicing', exact: true })
    .click();
  check('canceling exit keeps the practice work', (await drawing()).length === 2);
  await guided.getByRole('button', { name: 'Guided builds' }).click();
  await choose('Build a slider-crank');
  await guided.getByText(/Step 1 of .*Build a slider-crank/).waitFor();
  check(
    'switching from an unfinished build enters the new build directly',
    (await page.getByRole('dialog').count()) === 0 && (await drawing()).length === 0
  );
  await guided.getByRole('button', { name: 'Close tutorial' }).click();
  await page.getByRole('button', { name: 'Restore Original Drawing' }).click();
  await guided.waitFor({ state: 'hidden' });
  await waitForReady(page);
  check(
    'leaving practice restores the original drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  await (await openMenu(page)).click();

  for (const title of [
    'Build a hydraulic crosshead',
    'Build a slider-crank',
    'Build a cylinder-driven rocker',
    'Build a pin-in-slot rocker',
  ]) {
    await choose(title);
    await guided.waitFor();
    check(title + ' starts on a bare grid', (await drawing()).length === 0);
    const count = await guided.locator('.stepBar').count();
    for (let n = 1; n <= count; n++) {
      await guided
        .locator('.stepBar.here')
        .getAttribute('aria-label')
        .then((label) => assert.equal(label, 'Step ' + n));
      if (title.includes('crosshead') && n === 2) {
        await page.evaluate(() => {
          const grid = ng.getComponent(document.querySelector('app-new-grid'));
          grid.mechanismSrv.activeObjService.updateSelectedObj(grid.mechanismSrv.links[0]);
          grid.mechanismSrv.addJointAtCOM();
          ng.applyChanges(grid);
        });
        check(
          'the platen step waits for its third point to reach the opposite side',
          (await guided.locator('.doItButton').isVisible()) && (await drawing()).length === 3
        );
      }
      await guided.locator('.doItButton').click();
      if (n < count) {
        await guided.locator('.nextButton').click();
        if (n === 1) {
          await guided.getByRole('button', { name: 'Previous step' }).click();
          assert.ok(await guided.locator('.doneNote').isVisible());
          await guided.locator('.nextButton').click();
        }
      }
    }
    await guided.locator('.doneCard').waitFor();
    check(
      title + ' finishes on a measured joint velocity',
      /cm\/s/.test(await guided.locator('.doneLine').innerText())
    );
    if (title.includes('crosshead')) {
      check(
        'the driven cylinder has a grounded welded frame and a welded platen',
        await page.evaluate(() => {
          const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
          const [ram] = m.sealedStructures();
          return (
            ram.seal.input &&
            ram.mountA.ground &&
            ram.mountA.isWelded &&
            ram.mountB.isWelded &&
            m.links.length === 2 &&
            m.oneValidMechanismExists()
          );
        })
      );
      await page.screenshot({ path: out + '/crosshead-complete.png' });
    }
    if (!title.includes('pin-in-slot')) {
      await guided.getByRole('button', { name: 'Guided builds' }).click();
      await panel.getByRole('heading', { name: 'Guided builds' }).waitFor();
      continue;
    }
    await guided.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Restore Original Drawing' }).click();
    await guided.waitFor({ state: 'hidden' });
    await waitForReady(page);
    await (await openMenu(page)).click();
  }
  check(
    'leaving after switching builds restores the pre-tutorial drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  check('the builds reported no browser errors', errors.length === 0);
} finally {
  await browser.close();
  await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2));
}
