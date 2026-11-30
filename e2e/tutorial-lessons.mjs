import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { waitForReady } from './app-ready.mjs';
import { contactSheet, filmstrip } from './filmstrip.mjs';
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
  const activeStep = () => panel.locator('.lessonProgress span').innerText();
  const modeOnCanvas = () =>
    page.evaluate(() =>
      ng.getComponent(document.querySelector('app-new-grid')).tabService.getCurrentTab()
    );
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
  check('all four modes are listed', (await panel.locator('.lessonChoices button').count()) === 4);
  check(
    'keyboard focus enters the tutorial at its heading',
    await panel
      .getByRole('heading', { name: 'Learn PMKS' })
      .evaluate((node) => node === document.activeElement)
  );
  await page.screenshot({ path: `${out}/catalog-desktop.png` });

  await choose('Build a four-bar');
  const guided = page.locator('app-tutorial-panel');
  await guided.waitFor();
  await page.locator('.starterLink').waitFor();
  check('the guided build opens on a bare grid', (await drawing()).length === 0);
  check(
    'the practice Undo stack does not contain the original drawing',
    await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled()
  );
  await guided.getByRole('button', { name: 'Do This Step For Me' }).click();
  await waitForReady(page);
  check('the practice build draws its first link', (await drawing()).length === 2);
  await guided.getByRole('button', { name: 'Close tutorial' }).click();
  await page.getByRole('button', { name: 'Keep Practicing' }).click();
  check('canceling exit keeps the practice work', (await drawing()).length === 2);
  await guided.getByRole('button', { name: 'Close tutorial' }).click();
  await page.getByRole('button', { name: 'Restore Original Drawing' }).click();
  await guided.waitFor({ state: 'hidden' });
  await waitForReady(page);
  check(
    'leaving practice restores the original drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  await (await openMenu(page)).click();

  async function construct(label) {
    await panel.getByRole('heading', { name: 'Draw the first link' }).waitFor();
    check(label + ' starts empty', (await drawing()).length === 0);
    for (let n = 0; n < 12; n++) {
      if (await panel.getByRole('heading', { name: 'Build complete' }).isVisible()) break;
      const step = await activeStep();
      if (label === 'Build a welded linkage' && n === 0) {
        await page.mouse.click(500, 510, { button: 'right' });
        await page
          .locator('.cdk-overlay-container')
          .getByText('Link', { exact: true })
          .first()
          .click();
        await page.mouse.move(500, 440, { steps: 12 });
        await page.mouse.click(500, 440);
      } else {
        await button('Do This Step For Me').click();
      }
      await panel
        .locator('.lessonProgress span')
        .filter({ hasText: step })
        .waitFor({ state: 'hidden', timeout: 4000 });
      if (n === 0) {
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await panel.getByRole('heading', { name: 'Draw the first link' }).waitFor();
        await button('Do This Step For Me').click();
      }
    }
    check(
      label + ' produces a runnable mechanism',
      await page.evaluate(() =>
        ng
          .getComponent(document.querySelector('app-new-grid'))
          .mechanismSrv.oneValidMechanismExists()
      )
    );
  }
  for (const title of [
    'Build a welded linkage',
    'Build a slider-crank',
    'Build a cylinder-driven rocker',
    'Build a pin-in-slot rocker',
  ]) {
    await choose(title);
    await construct(title);
    if (title === 'Build a welded linkage') {
      check(
        'both ternary plates have three working pins',
        await page.evaluate(() => {
          const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
          return (
            srv.links.filter(
              (link) =>
                link.joints.length === 3 &&
                link.joints.every((pin) => pin.ground || pin.links.length >= 2)
            ).length === 2
          );
        })
      );
    }
    await page.screenshot({ path: out + '/' + title.replaceAll(' ', '-') + '.png' });
    await button('Browse tutorials').click();
  }
  const samples = [
    ['Edit', 'Dimension and hold a link', 'Read the starting geometry'],
    ['Synthesis', 'Synthesize from three positions', 'Set up the end-effector link'],
    ['Kinematic Analysis', 'Read joint and link plots', 'Plot the sliding joint'],
    ['Force Analysis', 'Read reactions and input effort', 'Follow a joint reaction'],
  ];
  for (const [mode, topic, firstStep] of samples) {
    await choose(mode);
    check(`${mode} has three branches`, (await panel.locator('.lessonChoice.topic').count()) === 3);
    check(
      mode + ' previews the actual mode panel',
      (await modeOnCanvas()) ===
        { Edit: 1, Synthesis: 0, 'Kinematic Analysis': 2, 'Force Analysis': 3 }[mode]
    );
    await button('Canvas').click();
    check(
      mode + ' tours the canvas',
      (await button('Canvas').getAttribute('aria-pressed')) === 'true'
    );
    await choose(topic);
    if (mode !== 'Synthesis') {
      await construct(topic);
      await button('Continue to ' + topic).click();
    }
    await panel.getByRole('heading', { name: firstStep }).waitFor();
    check(
      `${topic} opens its first checkpoint`,
      (await panel.getByRole('heading', { name: firstStep }).isVisible()) &&
        (await panel.getByText('What to look for').isVisible())
    );
    await page.locator('.spotlightControl').waitFor();
    await button('Next step').press('Enter');
    check(`${mode} advances by keyboard`, (await activeStep()).startsWith('Step 2'));
    if (mode === 'Edit') {
      const originalLengthPose = await drawing();
      await button('Show on Canvas').click();
      check(
        'the length demonstration changes the practice linkage on the canvas',
        JSON.stringify(await drawing()) !== JSON.stringify(originalLengthPose)
      );
    }
    await button('Previous').click();
    check(`${mode} can review the previous step`, (await activeStep()).startsWith('Step 1'));
    await button(`${mode} lessons`).click();
    await button('All modes').click();
  }

  await choose('Force Analysis');
  await choose('Read reactions and input effort');
  await construct('Loaded crank');
  await button('Continue to Read reactions and input effort').click();
  await page.locator('.spotlightPart').waitFor();
  check(
    'the loaded example opens Force Analysis and highlights an actual reaction joint',
    (await modeOnCanvas()) === 3 && JSON.stringify(await drawing()) !== JSON.stringify(before)
  );
  await page.screenshot({ path: `${out}/exercise-desktop.png` });
  await film.during(75, 10, 'force-demo', async () => {
    await button('Next step').click();
    await button('Show on Canvas').click();
    const start = await page.evaluate(() => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return grid.mechanismSrv.currentTimeSeconds();
    });
    await page.waitForFunction((startTime) => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return (
        grid.mechanismSrv.isPlaying &&
        Math.abs(grid.mechanismSrv.currentTimeSeconds() - startTime) > 0.01
      );
    }, start);
  });
  check('the force demonstration plays the mechanism', true);
  await button('Next step').click();
  await button('Finish lesson').click();
  check(
    'completion offers the other branches',
    (await panel.getByRole('heading', { name: 'Lesson complete' }).isVisible()) &&
      (await panel.locator('.lessonChoice.topic').count()) === 2
  );
  await button('All modes').click();
  await choose('Force Analysis');
  check(
    'the mode list marks the completed lesson',
    await button(/^Read reactions and input effort/)
      .getByText('Complete')
      .isVisible()
  );
  await choose('Compare static and in-motion loads');
  await construct('Mass and inertia');
  await button('Continue to Compare static and in-motion loads').click();
  await panel.getByRole('heading', { name: 'Give a moving link mass' }).waitFor();
  check('the force lesson switches to Edit for the mass setup step', (await modeOnCanvas()) === 1);
  await button('Next step').click();
  check(
    'the next step returns to Force Analysis to read the results',
    (await modeOnCanvas()) === 3
  );
  const practiceDrawing = await drawing();
  await button('Leave tutorial').click();
  await page.getByRole('button', { name: 'Use Tutorial Drawing' }).click();
  await panel.waitFor({ state: 'hidden' });
  await waitForReady(page);
  check(
    'keeping the practice drawing keeps its joints',
    (await drawing()).length === practiceDrawing.length
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await waitForReady(page);
  check(
    'one project Undo returns to the original drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );

  await page.close();
  const practice = await desktop.newPage();
  watch(practice);
  await practice.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(practice);
  await (await openMenu(practice)).click();
  const practicePanel = practice.locator('app-tutorial-lessons');
  await practicePanel.getByRole('button', { name: /^Synthesis/ }).click();
  await practicePanel.getByRole('button', { name: /^Synthesize from three positions/ }).click();
  await practice.getByRole('button', { name: /Motion.*3 Positions/ }).click();
  await practicePanel.getByRole('button', { name: 'Next step' }).click();
  await practicePanel.getByRole('button', { name: 'Show on Canvas' }).click();
  check(
    'Synthesis shows all three target positions on the grid',
    (await practice.locator('#canvas .synthPose').count()) === 3
  );
  await practicePanel.getByRole('button', { name: 'Next step' }).click();
  await practicePanel.getByRole('button', { name: 'Show on Canvas' }).click();
  await practice.waitForFunction(() => {
    const panel = ng.getComponent(document.querySelector('app-synthesis-panel'));
    return panel.solution.generated && !panel.solution.generating;
  });
  await practice.getByRole('button', { name: /^(Play|Pause) Preview$/ }).waitFor({ timeout: 5000 });
  check('the Synthesis example in the lesson generates a previewable solution', true);
  await practice.screenshot({ path: `${out}/synthesis-desktop.png` });
  await desktop.close();

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 650 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  await startQuiet(mobile);
  const phone = await mobile.newPage();
  watch(phone);
  await phone.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(phone);
  await (await openMenu(phone)).tap();
  const phonePanel = phone.locator('app-tutorial-lessons');
  await phonePanel.getByRole('button', { name: /^Synthesis/ }).tap();
  await phonePanel.getByRole('button', { name: /^Synthesize from three positions/ }).tap();
  await phonePanel.getByRole('button', { name: 'Next step' }).tap();
  const box = await phonePanel.boundingBox();
  check(
    'the lesson fits a 390 × 650 phone with reduced motion',
    box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 650
  );
  await phone.screenshot({ path: `${out}/exercise-phone.png` });
  await phonePanel.getByRole('button', { name: 'Show on Canvas' }).tap();
  check(
    'the phone can show the target positions from the footer',
    (await phone.locator('#canvas .synthPose').count()) === 3
  );
  await phonePanel.getByRole('button', { name: 'Hide Guide' }).tap();
  await phonePanel.waitFor({ state: 'hidden' });
  await (await openMenu(phone)).tap();
  const resumedStep = phonePanel.getByRole('heading', { name: 'Enter three targets' });
  await resumedStep.waitFor();
  check(
    'reopening Tutorials on the phone resumes the same step',
    (await phonePanel.locator('progress').getAttribute('value')) === '2'
  );
  check('the pages reported no uncaught errors', errors.length === 0);
  await contactSheet(`${out}/*-force-demo.png`, `${out}/motion-filmstrip.png`, 4, 0.35);
} finally {
  await browser.close();
  await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2));
}
