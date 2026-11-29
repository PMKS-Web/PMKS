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
  const film = filmstrip(page, out, { x: 1000, y: 0, width: 440, height: 680 });
  const panel = page.locator('app-tutorial-lessons');
  const button = (name) => panel.getByRole('button', { name });
  const choose = (title) => button(new RegExp(`^${title}`)).click();
  const activeStep = () => panel.locator('.lessonProgress span').innerText();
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
  await page.getByRole('button', { name: 'Cancel' }).click();
  check(
    'canceling the guided build brings back the catalog and keeps the drawing',
    (await panel.isVisible()) && JSON.stringify(await drawing()) === JSON.stringify(before)
  );

  const samples = [
    ['Edit', 'Dimension and hold a link', 'Read the starting geometry'],
    ['Synthesis', 'Synthesize from three positions', 'Set up the end-effector link'],
    ['Kinematic Analysis', 'Read joint and link plots', 'Plot the sliding joint'],
    ['Force Analysis', 'Read reactions and input effort', 'Follow a joint reaction'],
  ];
  for (const [mode, topic, firstStep] of samples) {
    await choose(mode);
    check(`${mode} has three branches`, (await panel.locator('.lessonChoice.topic').count()) === 3);
    await choose(topic);
    check(
      `${topic} opens its first checkpoint`,
      (await panel.getByRole('heading', { name: firstStep }).isVisible()) &&
        (await panel.getByText('What to look for').isVisible())
    );
    await button('Next step').press('Enter');
    check(`${mode} advances by keyboard`, (await activeStep()).startsWith('Step 2'));
    await button('Previous').click();
    check(`${mode} can review the previous step`, (await activeStep()).startsWith('Step 1'));
    await button(`${mode} lessons`).click();
    await button('All modes').click();
  }

  await choose('Force Analysis');
  await choose('Read reactions and input effort');
  await button('Find Punch Press in the Library').click();
  const library = page.getByRole('dialog').filter({ has: page.locator('app-templates') });
  await library.waitFor();
  check(
    'the practice button opens a library search',
    (await library.getByRole('textbox', { name: 'Search the library' }).inputValue()) ===
      'Punch Press'
  );
  await library.getByRole('button', { name: 'Close the library' }).click();
  check(
    'browsing an example does not replace the drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  await button('Open Force Analysis').click();
  const setup = page.getByText('Force Analysis Setup', { exact: true });
  await setup.waitFor();
  check(
    'the Force Analysis shortcut respects normal setup checks',
    (await button('Open Force Analysis').isVisible()) &&
      JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  await page
    .locator('#rightPanel .drawerPage')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await setup.waitFor({ state: 'hidden' });
  await page.screenshot({ path: `${out}/exercise-desktop.png` });
  await button('Next step').click();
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

  await page.close();
  const practice = await desktop.newPage();
  watch(practice);
  await practice.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(practice);
  await (await openMenu(practice)).click();
  const practicePanel = practice.locator('app-tutorial-lessons');
  await practicePanel.getByRole('button', { name: /^Synthesis/ }).click();
  await practicePanel.getByRole('button', { name: /^Synthesize from three positions/ }).click();
  await practicePanel.getByRole('button', { name: 'Open Synthesis' }).click();
  await practice.getByRole('button', { name: /Motion.*3 Positions/ }).click();
  const length = practice.getByRole('textbox', { name: 'End-effector Link length' });
  await length.fill('5');
  await length.press('Tab');
  await practice
    .locator('#synthesisPanel')
    .getByRole('button', { name: 'Center', exact: true })
    .click();
  await practicePanel.getByRole('button', { name: 'Next step' }).click();
  for (const [i, values] of [
    [0, 0, '0 deg'],
    [4, 2, '25 deg'],
    [7, 7, '50 deg'],
  ].entries()) {
    for (const [column, label] of ['X', 'Y', 'angle'].entries()) {
      const input = practice.getByRole('textbox', {
        name: `Position ${i + 1} ${label}`,
        exact: true,
      });
      await input.fill(String(values[column]));
      await input.press('Tab');
    }
  }
  await practicePanel.getByRole('button', { name: 'Next step' }).click();
  await practice.getByRole('button', { name: 'Generate Solutions' }).click();
  await practice.waitForFunction(() => {
    const panel = ng.getComponent(document.querySelector('app-synthesis-panel'));
    return panel.solution.generated && !panel.solution.generating;
  });
  await practice.getByRole('button', { name: /^(Play|Pause) Preview$/ }).waitFor({ timeout: 5000 });
  check('the Synthesis example in the lesson generates a previewable solution', true);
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
  await phonePanel.getByRole('button', { name: 'Close tutorials' }).tap();
  await phonePanel.waitFor({ state: 'hidden' });
  await (await openMenu(phone)).tap();
  const resumedStep = phonePanel.getByRole('heading', { name: 'Enter three targets' });
  await resumedStep.waitFor();
  check(
    'reopening Tutorials on the phone resumes the same step',
    (await phonePanel.locator('progress').getAttribute('value')) === '2'
  );
  check('the pages reported no uncaught errors', errors.length === 0);
  await contactSheet(`${out}/*-open.png`, `${out}/drawer-filmstrip.png`, 4, 0.7);
} finally {
  await browser.close();
  await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2));
}
