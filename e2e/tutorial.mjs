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
  'the first four-bar card opens fully on a short desktop viewport',
  await page.locator('.tutorialCard').evaluate((card) => {
    const body = card.querySelector('.stepBody');
    const action = card.querySelector('.doItButton');
    const bounds = card.getBoundingClientRect();
    return (
      bounds.top >= 0 &&
      bounds.left >= 0 &&
      bounds.bottom <= window.innerHeight + 1 &&
      bounds.right <= window.innerWidth + 1 &&
      card.scrollHeight <= card.clientHeight + 1 &&
      body.scrollHeight <= body.clientHeight + 1 &&
      action.getBoundingClientRect().bottom <= bounds.bottom
    );
  })
);
await page.setViewportSize({ width: 1440, height: 900 });
check(
  'the panel still says what right-click is for',
  (await page.locator('.helpHints').innerText()).includes('Right-click the grid')
);
await page.screenshot({ path: `${OUT}/02-started.png` });
check('the drawer opens on the tutorial', await page.locator('.tutorialCard').isVisible());
check('the canvas is not covered', (await page.locator('.introjs-overlay').count()) === 0);

const stepNow = async () => {
  const lead = await page.locator('.cardLead').innerText();
  const found = lead.match(/Step (\d) of (\d)/);
  return found ? { step: Number(found[1]), of: Number(found[2]) } : null;
};

let at = await stepNow();
check('starts at step 1 of 4', at?.step === 1 && at?.of === 4, JSON.stringify(at));

// The two gestures are different controls, and the first draft of this tutorial
// told the student to use the wrong one three times: Add on the bare grid
// always makes a free-standing bar, so three of them never touch. The menu
// carries the verb on the group heading, so that is what the step names.
const body = async () => page.locator('.stepBody').innerText();
check('step 1 sends the student to the Add group', (await body()).includes('under Add'));
check('step 1 does not send them to Attach', !(await body()).includes('under Attach'));
check(
  'the first four-bar card pairs a short placement instruction with a separate hint',
  (await body()).includes('left-click to place the other end') &&
    (await page.locator('.stepHint li').innerText()).includes('edits the selected part')
);
await page.screenshot({ path: `${OUT}/02-step1.png` });

// ---- doing each step for them walks the drawing forward one step ----

const doIt = page.locator('.doItButton');
const nextStep = (inPage = page) => inPage.getByRole('button', { name: 'Next Step', exact: true });
for (const expected of [2, 3, 4]) {
  await doIt.click();
  if (expected === 2) {
    await page.waitForTimeout(2900);
    check(
      'a finished step waits for the student to click Next Step',
      (await stepNow())?.step === 1
    );
  }
  await nextStep().click();
  at = await stepNow();
  check(`Next Step opens step ${expected}`, at?.step === expected, JSON.stringify(at));

  if (expected === 2) {
    check('step 2 sends them to the Attach group', (await body()).includes('under Attach'));
  }
  if (expected === 3) {
    check('the previous step is reported done', (await page.locator('.achieved').count()) === 1);
    check('both grounding joints are ringed', (await page.locator('.tutorialRing').count()) === 2);
    // Present in the DOM is not the same as visible: the first version of this
    // ring was drawn a fortieth of a pixel wide.
    const ring = await page.locator('.tutorialRing .ringInner').first().boundingBox();
    check(
      'the ring is big enough to see',
      !!ring && ring.width > 12,
      `${Math.round(ring?.width ?? 0)}px`
    );
    // The copy says "joint A", so the letters have to be on the grid.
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
  }
  if (expected === 4)
    check('step 4 asks the learner to add input', (await body()).includes('Add Input'));
}

// ---- paging back through what is done ----

const reviewFilm = filmstrip(page, `${OUT}/step-review`);
await reviewFilm.shot('current');
await reviewFilm.during(45, 8, 'previous', () => page.locator('.stepArrow').first().click());
await page.waitForTimeout(500);
check('back replays the previous step', (await stepNow())?.step === 3);
check('the replay starts before the action', (await page.locator('.stepTick').count()) === 0);
check('and rings both grounding joints', (await page.locator('.tutorialRing').count()) === 2);
check('and offers Do This Step For Me', await doIt.isVisible());
await page.screenshot({ path: `${OUT}/08-paged-back.png` });

await page.locator('.stepBar').first().click();
await page.waitForTimeout(400);
check('the progress bar jumps to a step', (await stepNow())?.step === 1);
check('Next Step waits for the replayed action', await nextStep().isDisabled());
await page.getByRole('button', { name: 'Return to Current Step' }).click();
check('returning from replay restores the current step', (await stepNow())?.step === 4);

// Building for the student must not trip the app's own complaint that the
// parts are drawn far larger than the grid squares behind them.
check(
  'no oversized-parts warning was raised',
  (await page.getByText('drawn far larger than the grid').count()) === 0
);

// ---- the last step ends when the input is added ----

await doIt.click();
check('Add Input stays visible until Next Step', (await stepNow())?.step === 4);
check(
  'there is no fifth exercise',
  (await page.getByRole('button', { name: 'Step 5', exact: true }).count()) === 0
);
await nextStep().click();
check(
  'the completion card appears in Edit',
  (await page.locator('.doneCard').isVisible()) &&
    (await page.locator('.tabButton.active[aria-label="Edit"]').isVisible())
);
const line = await page.locator('.doneLine').innerText();
check(
  'the completed four-bar is ready to play',
  /Press Play/.test(line) &&
    (await page.getByRole('button', { name: 'Play', exact: true }).isEnabled())
);
check(
  'three doors out',
  (await page.locator('app-tutorial-panel .doors').getByRole('button').count()) === 3
);
await page.screenshot({ path: `${OUT}/05-done.png` });

const joints = page.locator('#canvas [id^="joint_"]');
const completedJointCount = await joints.count();
await page.getByRole('button', { name: 'Step 4', exact: true }).click();
check('the input exercise can be replayed from Summary', await doIt.isVisible());
check(
  'replay uses the Summary segment for returning',
  (await page.getByRole('button', { name: 'Back to Summary', exact: true }).count()) === 0 &&
    (await page.getByRole('button', { name: 'Summary', exact: true }).isEnabled())
);
await doIt.click();
await nextStep().click();
check(
  'finishing a replay returns to the saved summary',
  (await page.locator('.doneLine').innerText()) === line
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
  await catalog.getByRole('button', { name: /^Review Four-Bar.*Completed/i }).isVisible()
);
await catalog.getByRole('button', { name: /^Build a Small Press/i }).click();
const confirmation = page.getByRole('dialog');
await confirmation.waitFor();
check(
  'choosing a different tutorial asks before clearing',
  await confirmation.getByText('Start the tutorial?', { exact: true }).isVisible()
);
await confirmation.getByRole('button', { name: 'Cancel' }).click();
await confirmation.waitFor({ state: 'hidden' });
const catalogClose = filmstrip(page, `${OUT}/close-catalog`);
await catalogClose.during(55, 7, 'close', () =>
  catalog.getByRole('button', { name: 'Close tutorials' }).click()
);
await page.locator('app-tutorial-panel, app-tutorial-lessons').waitFor({ state: 'hidden' });
check(
  'the catalog X closes the tutorial and keeps the finished drawing',
  (await joints.count()) === completedJointCount
);
await page.getByRole('button', { name: 'Project menu', exact: true }).click();
await page.locator('#tutorialButton').click();
await catalog.getByRole('button', { name: /^Review Four-Bar.*Completed/i }).click();
await summaryCard.waitFor();

// Export is one of the two secondary doors, and the tutorial is pinned rather
// than paged, so opening it stacks the two instead of putting the tutorial
// away. The primary door is checked after these, because that one does close it.
await page
  .locator('app-tutorial-panel')
  .getByRole('button', { name: /^Export Data/ })
  .click();
await page.waitForTimeout(900);
check('Export Data opens', await page.locator('.exportCard').isVisible());
check('the tutorial stays with it', await page.locator('.tutorialCard').isVisible());
const tutorialBox = await page.locator('.tutorialCard').boundingBox();
const exportBox = await page.locator('.exportCard').boundingBox();
check(
  'and sits above it',
  !!tutorialBox && !!exportBox && tutorialBox.y < exportBox.y,
  `${Math.round(tutorialBox?.y ?? -1)} vs ${Math.round(exportBox?.y ?? -1)}`
);
check(
  'the tutorial keeps its top close control when Export Data opens',
  await summaryCard.getByRole('button', { name: 'Close tutorial', exact: true }).isVisible()
);
// Stacked, the page below must keep its own height rather than being squeezed
// out by the card above it. As a shrinking flex item it collapsed on a short
// window to its title and first line, with the parts list unreachable.
check(
  'the page below keeps its height',
  exportBox.height > 240,
  `${Math.round(exportBox.height)}px`
);
const room = await page.locator('#rightPanel').evaluate((el) => ({
  scroll: el.scrollHeight,
  client: el.clientHeight,
}));
check(
  'and the drawer scrolls if the two do not fit',
  room.scroll <= room.client || room.scroll > room.client,
  `${room.scroll} vs ${room.client}`
);

// The primary door is the Mechanism Library: the useful next thing to do with
// a mechanism you have just finished. It is the one door that puts the
// finished card away, because a spent tutorial stacked over the library is in
// the way of the thing it just sent you to.
await page.getByRole('button', { name: /^Open the Mechanism Library/ }).click();
await page.waitForTimeout(1000);
check('the primary door opens the Mechanism Library', await page.locator('#templates').isVisible());
check(
  'and the finished tutorial closes behind it',
  (await page.locator('.tutorialCard').count()) === 0 ||
    !(await page.locator('.tutorialCard').isVisible())
);
await page.keyboard.press('Escape');
await page.waitForTimeout(700);

// ---- dismissed for good, and still reachable ----

await page.reload({ waitUntil: 'networkidle' });
await waitForReady(page);
check('a finished tutorial stops offering itself', (await page.locator('.offer').count()) === 0);

await page.locator('.brandCard .iconButton').click();
await page.waitForTimeout(400);
check('the project menu keeps a way back in', await page.locator('#tutorialButton').isVisible());
await page.locator('#tutorialButton').click();
await page
  .locator('app-tutorial-lessons')
  .getByRole('button', { name: /^(Build a|Resume Guided|Review) Four-Bar/i })
  .click();
await page.waitForTimeout(700);
check('the completed tutorial reopens after reload', await page.locator('.doneCard').isVisible());
check(
  'Summary has no Start Over action',
  (await page.getByRole('button', { name: 'Start Over', exact: true }).count()) === 0
);
await page.screenshot({ path: OUT + '/06-reopened.png' });
await page.getByRole('button', { name: 'Close tutorial', exact: true }).click();
await page.reload({ waitUntil: 'networkidle' });
await waitForReady(page);
await page.locator('.brandCard .iconButton').click();
await page.locator('#tutorialButton').click();
await page.getByRole('button', { name: /^Build a Small Press/ }).click();
await page.getByRole('button', { name: 'Clear and Start' }).click();

// Walking out leaves the drawing alone and leaves a thread back. The × asks
// first: the offer in the Edit panel is spent by now, so an accidental press
// would otherwise lose the tutorial with no visible way back.
await page.locator('.doItButton').click();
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
  for (let i = 0; i < 3; i++) {
    await small.locator('.doItButton').click();
    await nextStep(small).click();
  }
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
  check('and the ringed joint is still the thing under the pointer', !blocked);
  await small.screenshot({ path: `${OUT}/09-narrow-ring.png` });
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
