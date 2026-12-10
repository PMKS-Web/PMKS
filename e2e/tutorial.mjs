/**
 * The guided first build, end to end.
 *
 * Four moves from a bare grid to a working input, driven the way a student drives
 * it. What it is really guarding is that the tutorial reads its step off the
 * *drawing* rather than off a counter of its own — so every assertion here
 * about which step is showing is an assertion about the mechanism underneath.
 *
 *   PMKS_BASE_URL=<origin> node e2e/tutorial.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const FOUR_BAR = TEMPLATE_LINKAGES['4-Bar'];

const OUT = 'artifacts/tutorial';

const passed = [];
const failed = [];
const check = (name, pass, extra = '') => {
  (pass ? passed : failed).push(name);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(BASE, { waitUntil: 'networkidle' });
await waitForReady(page);

// The overlay tour this replaced. It dimmed the whole app to name four regions
// of the chrome, fired only on an empty grid, and could never be replayed.
check(
  'the old intro.js overlay is gone',
  (await page.locator('.introjs-tooltip, .introjs-overlay').count()) === 0
);

// ---- the offer, hanging off the Edit panel rather than replacing it ----

// A first visit offers a choice; opening the tutorial requires accepting it.
check(
  'a first visit leaves the tutorial closed',
  (await page.locator('.tutorialCard').count()) === 0
);
check('the tutorial invitation is visible', await page.locator('.offer').isVisible());
await page.screenshot({ path: `${OUT}/01-offer.png` });
await page.setViewportSize({ width: 1000, height: 500 });
const opening = filmstrip(page, `${OUT}/first-card`);
await opening.during(100, 7, 'open', () =>
  page.getByRole('button', { name: 'Start Tutorial', exact: true }).click()
);
check(
  'the first four-bar card fits the viewport and keeps the action visible on a short screen',
  await page.locator('.tutorialCard').evaluate((card) => {
    const action = card.querySelector('.doItButton');
    const bounds = card.getBoundingClientRect();
    return (
      bounds.top >= 0 &&
      bounds.left >= 0 &&
      bounds.bottom <= window.innerHeight + 1 &&
      bounds.right <= window.innerWidth + 1 &&
      card.scrollHeight <= card.clientHeight + 1 &&
      action.getBoundingClientRect().bottom <= bounds.bottom
    );
  })
);
await page.setViewportSize({ width: 1440, height: 900 });
await page.screenshot({ path: `${OUT}/02-started.png` });
check('the drawer opens on the tutorial', await page.locator('.tutorialCard').isVisible());
check('the canvas is not covered', (await page.locator('.introjs-overlay').count()) === 0);

const stepNow = async () => {
  const lead = await page.locator('.cardLead').innerText();
  const found = lead.match(/Step (\d) of (\d)/);
  return found ? { step: Number(found[1]), of: Number(found[2]) } : null;
};

let at = await stepNow();
check('starts at step 1 of 5', at?.step === 1 && at?.of === 5, JSON.stringify(at));

// The two gestures are different controls, and the first draft of this tutorial
// told the student to use the wrong one three times: Add on the bare grid
// always makes a free-standing bar, so three of them never touch. The menu
// carries the verb on the group heading, so that is what the step names.
const body = async () => page.locator('.stepBody').innerText();
const directions = page.locator('.stepChecklist .instructionLines li > span');
const task = (kind) =>
  page.locator('.stepChecklist [data-task-kind="' + kind + '"]').getByRole('checkbox');
const status = page.locator('.stepChecklist h4');
const play = () => page.getByRole('button', { name: 'Play', exact: true }).click();

check(
  'Auto-scroll is off by default',
  !(await page.getByRole('switch', { name: 'Auto-scroll', exact: true }).isChecked())
);
check(
  'step 1 states the goal in the checklist',
  (await task('action').count()) === 1 && (await status.innerText()) === 'In Progress'
);
check(
  'step 1 puts the Edit panel route before right-click and shows the Link icon',
  (await directions.first().innerText()).includes('In the Edit panel') &&
    (await directions.last().innerText()).includes('Right-click the grid') &&
    (await directions.last().innerText()).includes('left-click to place the other end') &&
    (await page.locator('.stepChecklist [data-mat-icon-name="new_link"]').last().isVisible())
);
check(
  'the Link icon is inline and both directions remain list items',
  await page
    .locator('.stepChecklist .instructionLines li')
    .evaluateAll(
      (items) =>
        items.length === 2 &&
        items.every(
          (item) =>
            getComputedStyle(item).display === 'list-item' &&
            item.querySelector('span > mat-icon[data-mat-icon-name="new_link"]')
        )
    )
);
await page.screenshot({ path: `${OUT}/02-step1.png` });
check('the first checklist starts unchecked', !(await task('action').isChecked()));

// ---- doing each step for them walks the drawing forward one step ----

const addLink = page.getByRole('button', { name: 'Add Link', exact: true });
check(
  'the Edit panel enables Add Link during step 1 and disables Add Cylinder',
  (await addLink.isEnabled()) &&
    (await page.getByRole('button', { name: 'Add Cylinder', exact: true }).isDisabled())
);
check(
  'the tutorial highlights Add Link in the Edit panel',
  await addLink.evaluate((button) => !!button.closest('.tutorial-next'))
);
await addLink.click();
check(
  'Add Link arms the grid from the Edit panel',
  await page.evaluate(
    () => ng.getComponent(document.querySelector('app-new-grid')).armedCanvasTool() === 'addLink'
  )
);
await addLink.click();

const firstLinkCenter = async () => {
  const a = await page.locator('#joint_A').boundingBox();
  const b = await page.locator('#joint_B').boundingBox();
  return {
    x: (a.x + b.x + a.width / 2 + b.width / 2) / 2,
    y: (a.y + b.y + a.height / 2 + b.height / 2) / 2,
  };
};
const doIt = page.locator('.doItButton');
async function assist(inPage = page) {
  await inPage.locator('.doItButton button').click();
  await inPage.locator('.tutorialCard.assisting').waitFor({ state: 'hidden' });
}
const nextStep = (inPage = page) => inPage.getByRole('button', { name: 'Next Step', exact: true });
for (const expected of [2, 3, 4]) {
  if (expected === 3) {
    const chain = filmstrip(page, OUT + '/assisted-chain');
    await chain.during(100, 22, 'attach', async () => {
      await doIt.locator('button').click();
      await page.waitForTimeout(500);
      check(
        'assistance pauses before creating the second link',
        !(await task('second-link').isChecked())
      );
      await page.waitForFunction(
        () => !!document.querySelector('[data-task-kind="second-link"] input:checked')
      );
      check(
        'the assisted chain adds the second link before the third',
        !(await task('third-link').isChecked()) && (await nextStep().isDisabled())
      );
      await page.locator('.tutorialCard.assisting').waitFor({ state: 'hidden' });
      check(
        'the third link completes the chain after the pause',
        await task('third-link').isChecked()
      );
    });
  } else {
    await assist();
  }
  if (expected === 2) {
    const { x, y } = await firstLinkCenter();
    await page.mouse.click(x, y);
    check(
      'selecting a link during step 1 keeps its Edit panel visible with controls frozen',
      (await page
        .locator('app-edit-panel .sectionBody[inert] .bandOverline')
        .first()
        .isVisible()) && (await page.locator('app-edit-panel hold-field-block').isVisible())
    );
    await page.waitForTimeout(2900);
    check(
      'a finished step waits for the student to click Next Step',
      (await stepNow())?.step === 1
    );
    check(
      'completing the first link checks its task and changes the heading to Complete',
      (await task('action').isChecked()) &&
        (await status.innerText()) === 'Complete' &&
        (await page.locator('.cardActions').getByText('Done', { exact: true }).count()) === 0
    );
  }
  await nextStep().click();
  at = await stepNow();
  check(`Next Step opens step ${expected}`, at?.step === expected, JSON.stringify(at));

  if (expected === 2) {
    check(
      'step 2 explains both Attach routes',
      (await directions.allTextContents()).every((hint) => hint.includes('under Attach'))
    );
    check('step 2 omits the bend-the-chain hint', !(await body()).includes('Bend the chain'));
    check(
      'step 2 lists a separate checkbox for each new link',
      !(await task('second-link').isChecked()) && !(await task('third-link').isChecked())
    );
    const { x, y } = await firstLinkCenter();
    await filmstrip(page, OUT + '/guided-link-drag').during(55, 10, 'move-link', async () => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 40, y + 30, { steps: 12 });
      await page.mouse.up();
    });
    const moved = await firstLinkCenter();
    check(
      'dragging the link moves it while keeping step 2 open',
      Math.hypot(moved.x - x, moved.y - y) > 20 && (await stepNow())?.step === 2
    );
    check(
      'the link Edit panel stays visible after the drag',
      await page.locator('app-edit-panel hold-field-block').isVisible()
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    const end = await page.locator('#joint_B').boundingBox();
    const endX = end.x + end.width / 2;
    const endY = end.y + end.height / 2;
    await page.mouse.click(endX, endY, { button: 'right' });
    await page.locator('#contextMenu').getByText('Link', { exact: true }).click();
    await page.mouse.move(endX + 120, endY - 65, { steps: 6 });
    await page.mouse.click(endX + 120, endY - 65);
    check(
      'adding one link checks only the first of the two tasks',
      (await task('second-link').isChecked()) &&
        !(await task('third-link').isChecked()) &&
        (await nextStep().isDisabled())
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    check('Undo reopens the attachment task', !(await task('second-link').isChecked()));
  }
  if (expected === 3) {
    check('the previous step is reported done', (await page.locator('.achieved').count()) === 1);
    check(
      'grounding gives menu and Edit panel routes, and hints at multi-select',
      (await directions.count()) >= 2 &&
        /click.*both joints/i.test(await page.locator('.stepHint').textContent())
    );
    check('both grounding joints are ringed', (await page.locator('.tutorialRing').count()) === 2);
    // Present in the DOM is not the same as visible: the first version of this
    // ring was drawn a fortieth of a pixel wide.
    const ring = await page.locator('.tutorialRing .ringInner').first().boundingBox();
    check(
      'the ring is big enough to see',
      !!ring && ring.width > 12,
      `${Math.round(ring?.width ?? 0)}px`
    );
    // The copy says "Joint A", so the letters have to be on the grid.
    const letters = await page.evaluate(() =>
      [...document.querySelectorAll('#canvas text')]
        .map((t) => (t.textContent || '').trim())
        .filter((t) => /^[A-Za-z]$/.test(t))
    );
    check('joint letters are showing', letters.includes('A'), letters.join(''));
    // Ringed is no use if it is behind a panel. The mechanism is built into the
    // clear space between the chrome for this reason: centered on the whole
    // canvas, a narrow window put the left-hand ground joint -- the one this
    // step rings and names -- underneath the Edit panel.
    const behindChrome = await page.evaluate(
      ({ x, y }) =>
        !!document
          .elementFromPoint(x, y)
          ?.closest('app-left-tabs, #rightPanel, .topStrip, app-playback-bar'),
      { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2 }
    );
    check('the ringed joint can actually be reached', !behindChrome);
    await page.screenshot({ path: `${OUT}/03-step3-ring.png` });
    const grounds = task('ground');
    check(
      'grounding starts with one unchecked item for each joint',
      (await grounds.count()) === 2 &&
        !(await grounds.first().isChecked()) &&
        !(await grounds.last().isChecked())
    );
    await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2, { button: 'right' });
    await page.locator('#contextMenu').getByText('Grounded', { exact: true }).click();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-task-kind="ground"] input:checked').length === 1
    );
    const checkedGrounds = await grounds.evaluateAll(
      (inputs) => inputs.filter((input) => input.checked).length
    );
    check(
      'grounding one joint checks only that joint',
      checkedGrounds === 1 && (await nextStep().isDisabled())
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    check(
      'Undo clears the grounding check',
      !(await grounds.first().isChecked()) && !(await grounds.last().isChecked())
    );
  }
  if (expected === 4)
    check(
      'step 4 asks the learner to turn on Driven Input and set Input Speed to 20',
      (await body()).includes('Driven Input') && /20 RPM/.test(await body())
    );
}

// ---- paging back through what is done ----

const reviewFilm = filmstrip(page, `${OUT}/step-review`);

const drawingState = () =>
  page.locator('app-tutorial-panel').evaluate((node) => {
    const { history } = ng.getComponent(node).tutorial;
    return [history.currentEntry(), history.urlGenerationService.generateUrlQuery()];
  });
const groundedDrawing = await drawingState();
await reviewFilm.shot('current');
await reviewFilm.during(45, 8, 'previous', () => page.locator('.stepArrow').first().click());
check('back shows the completed grounding step', (await stepNow())?.step === 3);
check(
  'both grounding tasks stay complete with no assistance or rings',
  (await task('ground').first().isChecked()) &&
    (await task('ground').last().isChecked()) &&
    !(await doIt.isVisible()) &&
    (await page.locator('.tutorialRing').count()) === 0
);

await page.locator('.stepBar').first().click();
check(
  'the first step remains complete',
  (await stepNow())?.step === 1 && (await nextStep().isEnabled())
);
await page.mouse.click(760, 570, { button: 'right' });
const menuLink = page.locator('#contextMenu').getByText('Link', { exact: true });
await menuLink.waitFor();
check(
  'the grid context menu still opens with Link disabled while reviewing',
  await menuLink.evaluate(
    (text) => text.closest('[aria-disabled="true"], .cm-disabled, :disabled') !== null
  )
);
await page.keyboard.press('Escape');
check(
  'going back does not create a drawing history entry',
  JSON.stringify(await drawingState()) === JSON.stringify(groundedDrawing)
);
await page.getByRole('button', { name: 'Undo', exact: true }).click();
check(
  'Undo from step one changes the real drawing',
  (await drawingState())[0] !== groundedDrawing[0]
);
await page.getByRole('button', { name: 'Redo', exact: true }).click();
check(
  'Redo restores the real drawing',
  JSON.stringify(await drawingState()) === JSON.stringify(groundedDrawing)
);
await nextStep().click();
await nextStep().click();
await nextStep().click();
check(
  'Next Step returns to the editable input card',
  (await stepNow())?.step === 4 && (await doIt.isVisible())
);

// Building for the student must not trip the app's own complaint that the
// parts are drawn far larger than the grid squares behind them.
check(
  'no oversized-parts warning was raised',
  (await page.getByText('drawn far larger than the grid').count()) === 0
);

// ---- the input unlocks a separate exercise about the graph ----

const assistedInput = filmstrip(page, OUT + '/assisted-input');
await assistedInput.during(105, 18, 'input-and-speed', async () => {
  await doIt.locator('button').click();
  await page.waitForFunction(
    () => document.querySelector('[data-task-kind="input"] input')?.checked
  );
  check(
    'assistance checks Driven Input and leaves Input Speed waiting',
    !(await task('speed').isChecked()) && (await nextStep().isDisabled())
  );
  await page.waitForTimeout(500);
  check('the input speed has its own pause', !(await task('speed').isChecked()));
  await page.locator('.tutorialCard.assisting').waitFor({ state: 'hidden' });
});
check(
  'Do This Step For Me sets the four-bar speed to 20',
  await page.evaluate(() => {
    const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    return Math.abs(m.driveSpeedOf(m.joints.find((joint) => joint.input))) === 20;
  })
);
await page.getByRole('button', { name: 'Undo', exact: true }).click();
check(
  'Undo removes the assisted speed entry while keeping Driven Input on',
  (await task('input').isChecked()) && !(await task('speed').isChecked())
);
await page.getByRole('button', { name: 'Redo', exact: true }).click();
check('Redo restores the assisted speed entry', await task('speed').isChecked());
check('Add Input stays visible until Next Step', (await stepNow())?.step === 4);
await nextStep().click();
check(
  'step 5 asks for Kinematic Analysis and Joint B',
  (await body()).includes('Kinematic Analysis') &&
    (await body()).includes('Joint B') &&
    (await nextStep().isDisabled())
);
const mode = page.getByRole('button', { name: /^Kinematic Analysis/ }).first();
const graphFilm = filmstrip(page, OUT + '/kinematic-step');
await graphFilm.during(55, 8, 'open-kinematics', () => mode.click());
check(
  'opening Kinematics without selecting the joint leaves the step unfinished',
  await nextStep().isDisabled()
);
check(
  'the checklist records entering Kinematic Analysis separately from opening the graph',
  (await task('analysis').isChecked()) &&
    !(await task('graph').isChecked()) &&
    !(await task('play').isChecked())
);
const bRing = page.locator('.tutorialRing .ringInner');
await bRing.waitFor();
const jointB = page.locator('#joint_B');
await jointB.evaluate((joint) => {
  const panel = document.querySelector('app-left-tabs .panel.analysis');
  const { x, width } = joint.getBoundingClientRect();
  const right = panel.getBoundingClientRect().right;
  const grid = ng.getComponent(document.querySelector('app-new-grid'));
  grid.svgGrid.panZoomObject.panBy({ x: right - 3 - x - width / 2, y: 0 });
});
check(
  'the highlighted joint remains clickable through the analysis panel shadow gutter',
  await jointB.evaluate((joint) => {
    const { x, y, width, height } = joint.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === joint;
  })
);
await graphFilm.during(55, 9, 'select-joint', () => jointB.click());
const graph = page
  .locator('app-analysis-panel app-analysis-graph-section')
  .filter({ hasText: 'Position' })
  .first();
check(
  'selecting B opens its Position graph',
  (await graph.locator('.graphHeader[aria-expanded="true"]').isVisible()) &&
    (await graph.evaluate((el) => ng.getComponent(el).mechPart())) === 'B' &&
    (await task('graph').isChecked())
);
await graph.screenshot({ path: `${OUT}/position-graph.png`, animations: 'disabled' });
check(
  'the last checklist still requires Play after the graph is open',
  !(await task('play').isChecked()) && (await nextStep().isDisabled()) && (await doIt.isVisible())
);
await play();
await status.getByText('Complete', { exact: true }).waitFor();
check('Play checks the last item', await task('play').isChecked());
await nextStep().click();
check(
  'the completion card appears in Kinematic Analysis',
  (await page.locator('.doneCard').isVisible()) &&
    (await mode.evaluate((el) => el.classList.contains('active')))
);
const line = await page.locator('.doneLine').innerText();
check(
  'playback continues on Summary after starting it in the last step',
  await page.getByRole('button', { name: 'Pause', exact: true }).isVisible()
);
await page.getByRole('button', { name: 'Pause', exact: true }).click();
const choices = page.locator('.doneCard .tutorialChoices').getByRole('button');
check(
  'Summary lists the five other guided builds',
  (await choices.count()) === 5 &&
    (await choices.filter({ hasText: /Four-Bar/ }).count()) === 0 &&
    (await choices.filter({ hasText: /Mechanism Library|Export Data|Share Project/ }).count()) === 0
);
await page.screenshot({ path: `${OUT}/05-done.png` });

const joints = page.locator('#canvas [id^="joint_"]');
const completedJointCount = await joints.count();
const completeState = await drawingState();
await page.getByRole('button', { name: 'Step 4', exact: true }).click();
check(
  'reviewing the input step keeps both tasks checked with the existing drawing',
  (await task('input').isChecked()) &&
    (await task('speed').isChecked()) &&
    !(await doIt.isVisible()) &&
    JSON.stringify(await drawingState()) === JSON.stringify(completeState)
);
check(
  'the four-bar review shows the target speed and Enter instruction',
  /20 RPM/.test(await page.locator('.stepChecklist').innerText()) &&
    /press Enter/i.test(await page.locator('.stepChecklist').innerText())
);
await nextStep().click();
check(
  'reviewing the analysis step retains the graph and Play checks',
  (await task('analysis').isChecked()) &&
    (await task('graph').isChecked()) &&
    (await task('play').isChecked()) &&
    !(await doIt.isVisible())
);
await page.getByRole('button', { name: 'Summary', exact: true }).click();
check(
  'returning to Summary preserves the drawing and completion',
  (await page.locator('.doneLine').innerText()) === line &&
    JSON.stringify(await drawingState()) === JSON.stringify(completeState)
);
const summaryCard = page.locator('.doneCard');
check(
  'Summary uses the same top navigation as a tutorial step',
  await summaryCard.evaluate((card) => {
    const back = card.querySelector('back-link button').getBoundingClientRect();
    const close = card.querySelector('close-button button').getBoundingClientRect();
    const { top, left, right } = card.getBoundingClientRect();
    return (
      back.left - left < 24 &&
      right - close.right < 24 &&
      back.top - top < 30 &&
      close.top - top < 30 &&
      ![...card.querySelectorAll('.doneActions button')].some(
        (button) => button.textContent.trim() === 'Close'
      )
    );
  })
);
await page.getByRole('button', { name: 'Back to Tutorials', exact: true }).click();
const catalog = page.getByRole('region', { name: 'Guided Builds' });
await catalog.waitFor();
check(
  'returning to the examples keeps the finished four-bar on the grid',
  completedJointCount > 0 && (await joints.count()) === completedJointCount
);
check(
  'the catalog marks the four-bar complete',
  await catalog.getByRole('button', { name: /^Four-Bar.*Completed/i }).isVisible()
);
await catalog.getByRole('button', { name: /^Small Press/i }).click();
const confirmation = page.getByRole('dialog');
await confirmation.waitFor();
check(
  'choosing a different tutorial asks before clearing',
  await confirmation.getByText('Start the tutorial?', { exact: true }).isVisible()
);
await confirmation.getByRole('button', { name: 'Cancel' }).click();
await confirmation.waitFor({ state: 'hidden' });
await catalog.getByRole('button', { name: /^Four-Bar.*Completed/i }).click();
check(
  'choosing the same build asks before clearing the live drawing',
  await confirmation.getByText('Start the tutorial again?', { exact: true }).isVisible()
);
await confirmation.getByRole('button', { name: 'Cancel' }).click();
await confirmation.waitFor({ state: 'hidden' });
const catalogClose = filmstrip(page, `${OUT}/close-catalog`);
await catalogClose.during(55, 7, 'close', () =>
  catalog.getByRole('button', { name: 'Close Tutorials' }).click()
);
await page.locator('app-tutorial-panel, app-tutorial-lessons').waitFor({ state: 'hidden' });
check(
  'the catalog X closes the tutorial and keeps the finished drawing',
  (await joints.count()) === completedJointCount
);
await page.getByRole('button', { name: 'Project menu', exact: true }).click();
await page.locator('#tutorialButton').click();
await catalog.getByRole('button', { name: /^Four-Bar.*Completed/i }).click();
await confirmation.waitFor();
check(
  'reopening the catalog offers a fresh run for the completed linkage',
  await confirmation.getByText('Start the tutorial again?', { exact: true }).isVisible()
);
await confirmation.getByRole('button', { name: 'Cancel' }).click();
await confirmation.waitFor({ state: 'hidden' });
await catalog.getByRole('button', { name: 'Close Tutorials' }).click();

// ---- dismissed for good, and still reachable ----

await page.reload({ waitUntil: 'networkidle' });
await waitForReady(page);
check('a finished tutorial stops offering itself', (await page.locator('.offer').count()) === 0);

await page.locator('.brandCard .iconButton').click();
await page.waitForTimeout(400);
check('the project menu keeps a way back in', await page.locator('#tutorialButton').isVisible());
await page.locator('#tutorialButton').click();
await catalog.waitFor();
check(
  'the catalog still shows the completed four-bar after reload',
  await catalog.getByRole('button', { name: /^Four-Bar.*Completed/i }).isVisible()
);
await page.screenshot({ path: OUT + '/06-reopened.png' });
await catalog.getByRole('button', { name: /^Small Press/i }).click();
await page.getByRole('button', { name: 'Clear and Start' }).click();
check(
  'confirming a catalog choice opens the chosen tutorial',
  (await page.locator('.cardLead').innerText()).includes('small press')
);

// Walking out leaves the drawing alone and leaves a thread back. The × asks
// first: the offer in the Edit panel is spent by now, so an accidental press
// would otherwise lose the tutorial with no visible way back.
await assist();
await nextStep().click();
await page.locator('.closeCard').click();
await page.waitForTimeout(700);
// A dialog asking permission was too heavy for something that costs nothing:
// the drawing is untouched either way. It closes, and then says where it went.
check(
  'closing does not stop to ask',
  (await page.locator('.mat-mdc-dialog-container').count()) === 0
);
check(
  'and a message names where it went',
  /project menu/i.test(
    await page
      .locator('app-notification-stack')
      .innerText()
      .catch(() => '')
  )
);
// Closed rather than removed: the drawer parks off the edge, so the card is
// still in the document and only `isVisible` can tell the difference. It now
// leaves on an animation rather than vanishing, so wait it out instead of
// reading the frame the click landed on.
await page
  .locator('.tutorialCard')
  .waitFor({ state: 'hidden', timeout: 4000 })
  .catch(() => {});
check('exiting closes the drawer', !(await page.locator('.tutorialCard').isVisible()));
// The thread back has to survive a selection. It used to live inside the Edit
// panel's *empty* state, and closing the tutorial past step two leaves a joint
// selected -- so it vanished at the moment it became the only way back.
check('the Edit panel keeps a resume line', await page.locator('.resumeCard').isVisible());
check(
  'the resume line says where it stopped',
  /step \d of 7/.test(await page.locator('.resumeCard').innerText()),
  (await page.locator('.resumeCard').innerText()).trim().replace(/\s+/g, ' ')
);
await page.screenshot({ path: `${OUT}/07-resume.png` });

// ---- a narrow window, where the placement has gone wrong twice ----
//
// The mechanism is built into the strip between the left panel and the drawer.
// Centered on the whole canvas it landed under the left panel; measured against
// the space *below* that panel it was fine until the panel grew — which is
// exactly what selecting a joint does on the way from step three to step four.
{
  const narrow = await browser.newContext({ viewport: { width: 800, height: 760 } });
  const small = await narrow.newPage();
  await small.goto(BASE, { waitUntil: 'networkidle' });
  await waitForReady(small);
  await small.getByRole('button', { name: 'Start Tutorial', exact: true }).click();
  await small.waitForTimeout(600);
  const autoScroll = small.getByRole('switch', { name: 'Auto-scroll', exact: true });
  await autoScroll.click();
  const advance = filmstrip(small, OUT + '/auto-scroll');
  await advance.during(180, 19, 'complete', async () => {
    await assist(small);
    await small.waitForTimeout(1000);
    check(
      'Auto-scroll keeps the completed page visible during the pause',
      (await small.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 1'
    );

    await small.getByText(/^Step 2 of 5/).waitFor();
  });
  for (const expected of [3, 4]) {
    await assist(small);
    await small.getByText(new RegExp('^Step ' + expected + ' of 5')).waitFor();
  }
  check('Auto-scroll advances after each completed page', await autoScroll.isChecked());
  const lead = await small.locator('.cardLead').innerText();
  check('at 800px the tutorial reaches step 4', /Step 4/.test(lead), lead.replace(/\s+/g, ' '));
  const spot = await small.locator('.tutorialRing').boundingBox();
  const blocked = await small.evaluate(
    ({ x, y }) =>
      !!document
        .elementFromPoint(x, y)
        ?.closest('app-left-tabs, #rightPanel, .topStrip, app-playback-bar, #bottomBar'),
    { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }
  );
  check(
    'the Edit panel stays visible beside the tutorial on a narrow desktop',
    await small.locator('app-left-tabs .panel.edit').isVisible()
  );
  check('and the ringed joint is still the thing under the pointer', !blocked);
  await small.screenshot({ path: `${OUT}/09-narrow-ring.png` });
  await assist(small);
  await small.getByText(/^Step 5 of 5/).waitFor();
  await assist(small);
  check(
    'assistance starts Play and leaves the completed card visible during the pause',
    (await small.locator('[data-task-kind="play"]').getByRole('checkbox').isChecked()) &&
      (await small.getByRole('button', { name: 'Pause', exact: true }).isVisible()) &&
      (await small.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 5'
  );
  await small.locator('.doneCard').waitFor();
  check(
    'Auto-scroll opens Summary after Play and leaves the mechanism running',
    await small.getByRole('button', { name: 'Pause', exact: true }).isVisible()
  );
  await small.getByRole('button', { name: 'Step 1', exact: true }).click();
  await small.waitForTimeout(3400);
  check(
    'Auto-scroll stays on a completed card during review',
    (await small.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 1'
  );
  check(
    'the linkage keeps playing while an earlier card is open',
    await small.getByRole('button', { name: 'Pause', exact: true }).isVisible()
  );
  await small.getByRole('button', { name: 'Pause', exact: true }).click();
  await small.getByRole('button', { name: 'Back to Tutorials', exact: true }).click();
  await small.getByRole('button', { name: /^Four-Bar.*Completed/i }).click();
  await small.getByRole('button', { name: 'Clear and Start', exact: true }).click();
  await small.getByRole('dialog').waitFor({ state: 'hidden' });
  await small.locator('.doItButton').waitFor();
  check(
    'confirming the selected build clears the drawing and opens a fresh first step',
    (await small.locator('#canvas [id^="joint_"]').count()) === 0 &&
      (await small.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 1' &&
      (await small.locator('.doItButton').isVisible())
  );
  await small.getByRole('button', { name: 'Undo', exact: true }).click();
  check(
    'Undo can recover the drawing from before the fresh run',
    (await small.locator('#canvas [id^="joint_"]').count()) === 4
  );
  await narrow.close();
}

// ---- walking out of it, in a profile that has not met it ----
//
// Declining the invitation is remembered across reloads, while the project
// menu remains an explicit way to start the tutorial later.
{
  const declining = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const shy = await declining.newPage();
  await shy.goto(BASE, { waitUntil: 'networkidle' });
  await waitForReady(shy);
  check('it offers a choice', await shy.locator('.offer').isVisible());
  await shy.getByRole('button', { name: 'No thanks', exact: true }).click();
  await shy.waitForTimeout(700);
  check('closing it takes it away', (await shy.locator('.tutorialCard').count()) === 0);
  check('and does not leave the offer behind either', (await shy.locator('.offer').count()) === 0);
  await shy.reload({ waitUntil: 'networkidle' });
  await waitForReady(shy);
  check('and it stays gone next time', (await shy.locator('.tutorialCard').count()) === 0);
  check('including the offer', (await shy.locator('.offer').count()) === 0);
  await shy.locator('.brandCard .iconButton').click();
  await shy.waitForTimeout(350);
  check('but the project menu still has it', await shy.locator('#tutorialButton').isVisible());
  await declining.close();
}

// ---- arriving at somebody else's mechanism ----
//
// The tutorial stays closed there: a shared link means arriving to look at
// *that*, and a tutorial about drawing your first bar is an interruption. The
// offer card is what is left for that reader, once they have a bare grid.
{
  const visiting = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const guest = await visiting.newPage();
  await guest.goto(`${BASE}/?${FOUR_BAR}`, { waitUntil: 'networkidle' });
  await waitForReady(guest);
  check('a shared link is not interrupted', (await guest.locator('.tutorialCard').count()) === 0);
  await visiting.close();
}

await browser.close();
console.log(`\n${passed.length} passed, ${failed.length} failed`);
if (errors.length) console.log('console errors:\n' + errors.slice(0, 10).join('\n'));
process.exit(failed.length ? 1 : 0);
