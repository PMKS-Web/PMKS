/**
 * A joint's type, as one choice of four.
 *
 * Stage 0 of `docs/joint-type-and-cylinder-plan.md` replaced the Slider and
 * Welded switches with one control: Revolute, Prismatic, Pin-in-slot, Welded.
 * What has to hold, and what this walks:
 *
 * - Every press lands the two facts the type is made of -- a sliding block, a
 *   weld -- and costs exactly one entry in the history, whether it changes one
 *   of them or both. One Undo takes it back whole.
 * - The panel draws what the type has: Slider Angle only on a grounded slot,
 *   Mass Settings wherever there is a block, the grounded glyph set while
 *   Grounded is on, and the one inline state for a block with nowhere to slide.
 * - Grounded is its own switch beside the choice, and a change of type keeps it.
 * - A type the joint cannot take is grayed, says why on hover, and says it where
 *   a reader who cannot point will hear it.
 * - Parked mid-cycle, a change is still one entry and leaves nothing staged.
 * - A group of joints takes a type in one press, as one entry.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/joint-type.mjs
 */
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { openMechanism } from './app-ready.mjs';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';
import { filmstrip, contactSheet } from './filmstrip.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/joint-type';
/** Where a refused type's reason opens, which is a report of its own. */
const TIPS = 'artifacts/joint-type-tooltip';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

/** The four bits of state a type is: what each type of joint must come out as. */
const FACTS = {
  Revolute: { slider: false, welded: false },
  Prismatic: { slider: true, welded: true },
  'Pin-in-slot': { slider: true, welded: false },
  Welded: { slider: false, welded: true },
};

/** The Edit panel's Joint Type choice, read as data. */
const choice = (host = 'app-edit-panel') =>
  page.evaluate((selector) => {
    const block = document.querySelector(`${selector} segmented-block`);
    if (!block) return null;
    const panel = document.querySelector(selector);
    return {
      label: block.querySelector('.row .label')?.textContent?.trim() ?? null,
      mixed: block.querySelector('.mixed-state')?.textContent?.trim() ?? null,
      options: [...block.querySelectorAll('.cell')].map((cell) => {
        const button = cell.querySelector('button');
        const reason = button.getAttribute('aria-describedby');
        return {
          label: cell.querySelector('.text')?.textContent?.trim() ?? null,
          icon: cell.querySelector('mat-icon.glyph')?.getAttribute('data-mat-icon-name') ?? null,
          chosen: button.getAttribute('aria-pressed') === 'true',
          off: button.disabled,
          invalid: button.classList.contains('invalid'),
          reason: reason ? (document.getElementById(reason)?.textContent?.trim() ?? null) : null,
        };
      }),
      // The sentence alone: the state's own `textContent` would carry the
      // Material glyph's ligature ("error_outline") in front of it.
      nowhere:
        // The shared notice under the choice, lead and sentence together.
        panel
          .querySelector('segmented-block + app-panel-notice .panelNotice__copy')
          ?.textContent.replace(/\s+/g, ' ')
          .trim() ?? null,
      sliderAngle: [...panel.querySelectorAll('input-block .label')].some(
        (label) => label.textContent.trim() === 'Slider Angle'
      ),
      mass: panel.textContent.includes('Mass Settings'),
    };
  }, host);

/** What the drawing says about a joint, and where the history stands. */
const state = (id) =>
  page.evaluate((jointId) => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const mech = grid.mechanismSrv;
    const joint = mech.joints.find((one) => one.id === jointId);
    return {
      slider: joint.constructor.name === 'PrisJoint',
      welded:
        joint.constructor.name === 'PrisJoint' ? joint.rotates === false : joint.isWelded === true,
      ground: (mech.sliderFor(joint)?.ground ?? joint.ground) === true,
      entries: grid.saveHistoryService.history.length,
      index: grid.saveHistoryService.index,
      staged: grid.mechanismSrv.seedFromDisplay ?? null,
      atStart: mech.isAtStartPose(),
      input: joint.input === true,
      // Whether the machine this joint is in is solved: a drive written back
      // after the rebuild is on the joint and in the URL but not in this.
      runs: mech.mechanisms.some((one) => one.isMechanismValid()),
    };
  }, id);

const select = async (id) => {
  await page.evaluate((jointId) => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    grid.activeObjService.updateSelectedObj(grid.mechanismSrv.joints.find((j) => j.id === jointId));
  }, id);
  await page.waitForTimeout(400);
};

const pick = async (label, host = 'app-edit-panel') => {
  await page.locator(`${host} segmented-block button`, { hasText: label }).first().click();
  await page.waitForTimeout(700);
};

const history = (what) =>
  page
    .evaluate(
      (action) =>
        ng.getComponent(document.querySelector('app-new-grid')).saveHistoryService[action](),
      what
    )
    .then(() => page.waitForTimeout(700));

const openFourBar = async () => {
  await openMechanism(page, `${BASE}/?${payloads['4-Bar']}`);
  await page.locator('.tabButton', { hasText: 'Edit' }).first().click();
  await page.waitForTimeout(500);
};

// ------------------------------------------------ 1. a floating pin, all four
console.log('\nevery type, one press and one entry each');
await openFourBar();
await select('B');

const named = await choice();
record(
  'the choice is named and offers the four types, in the plan’s order',
  named?.label === 'Joint Type' &&
    JSON.stringify(named.options.map((one) => one.label)) ===
      JSON.stringify(['Revolute', 'Prismatic', 'Pin-in-slot', 'Welded']),
  named
);

// Revolute to Pin-in-slot and Welded to Revolute change one fact; Revolute to
// Prismatic and back change both, and must still be one press and one entry.
const WALK = ['Pin-in-slot', 'Prismatic', 'Welded', 'Revolute', 'Prismatic', 'Revolute'];
for (const type of WALK) {
  const before = await state('B');
  await pick(type);
  const after = await state('B');
  record(
    `${type}: the joint is what the choice says, in one entry`,
    after.slider === FACTS[type].slider &&
      after.welded === FACTS[type].welded &&
      after.entries - before.entries === 1 &&
      after.staged === null,
    { before, after }
  );
  const shown = await choice();
  record(
    `${type}: and the choice shows it chosen`,
    shown.options.find((one) => one.chosen)?.label === type,
    shown.options
  );
}

// One press, one Undo: the two-fact change is taken back whole.
const beforeUndo = await state('B');
await history('undo');
const undone = await state('B');
record(
  'one Undo takes back a change of both facts',
  undone.slider === true && undone.welded === true && undone.index === beforeUndo.index - 1,
  { beforeUndo, undone }
);
await history('redo');
record('and Redo puts it back', (await state('B')).slider === false, await state('B'));

// --------------------------------------------- 2. the rows each type carries
console.log('\nwhat the panel draws for each type');
await openFourBar();
await select('B');
await pick('Pin-in-slot');
const dangling = await choice();
record(
  'a block with nowhere to slide says so, once, under the choice',
  dangling.nowhere === 'Nowhere to slide. Drag it onto a link to cut its slot, or ground it.' &&
    dangling.options.find((one) => one.invalid)?.label === 'Pin-in-slot',
  dangling
);
record(
  'and the block has a mass to set, while a floating slot has no angle to type',
  dangling.mass === true && dangling.sliderAngle === false,
  { mass: dangling.mass, sliderAngle: dangling.sliderAngle }
);
await page.screenshot({ path: `${OUT}/1-nowhere-to-slide.png` });

await select('D');
await pick('Pin-in-slot');
const groundedSlot = await choice();
record(
  'a grounded slot has an angle of its own, and no complaint',
  groundedSlot.sliderAngle === true && groundedSlot.nowhere === null && groundedSlot.mass === true,
  groundedSlot
);
record(
  'and Grounded swaps every glyph for the set that stands on the frame',
  groundedSlot.options.every((one) => one.icon?.endsWith('_grounded')),
  groundedSlot.options.map((one) => one.icon)
);
await page.screenshot({ path: `${OUT}/2-grounded-slot.png` });

// The choice draws Revolute on the frame while Grounded is on, so it has to
// hand back a ground pin: taking the block away used to drop the ground.
await pick('Revolute');
const stillGrounded = await state('D');
record(
  'a change of type keeps the joint grounded',
  stillGrounded.ground === true && stillGrounded.slider === false,
  stillGrounded
);

// ------------------------------------------------------------ 3. the refusals
console.log('\nwhat a joint cannot be, and why');
await select('A');
const driven = await choice();
const refusedOn = (label) => driven.options.find((one) => one.label === label);
// A driven pin takes a slot, as a driven slider could always lose one (#384):
// a change of type is open exactly when the change back is. Welded is refused,
// and not by the input: a grounded input may be welded (the weld fuses the
// bars to each other, not to the frame), and A has only one link to fuse, so
// the weld's own reason is the true one.
record(
  'a driven pin may take either slot, and Welded carries the weld’s own reason',
  ['Prismatic', 'Pin-in-slot'].every((label) => refusedOn(label)?.off === false) &&
    refusedOn('Welded')?.off === true &&
    /A weld fuses the links that meet at a joint, and only one meets here/.test(
      refusedOn('Welded').reason ?? ''
    ) &&
    refusedOn('Revolute')?.chosen === true,
  driven.options
);

await page.hover('app-edit-panel segmented-block .cell:has-text("Welded")');
await page.waitForTimeout(900);
const tip = await page.locator('.mat-mdc-tooltip').first().textContent();
record(
  'and pointing at it says the same thing',
  /A weld fuses the links that meet at a joint, and only one meets here/.test(tip ?? ''),
  tip
);
await page.screenshot({ path: `${OUT}/3-refused.png` });

// And the round trip, on the crank that drives the four-bar: there and back,
// the joint is still the drive and the machine still runs. Taking the slot
// off ends with the ground put back, which went through a toggle that clears
// the drive and rebuilds; the drive was written back after the rebuild, so
// the joint and the URL said driven while the solved machine said otherwise.
await openFourBar();
await select('A');
const beforeTrip = await state('A');
await pick('Prismatic');
const asSlide = await state('A');
// A slide's cycle starts at one end of its stroke and the drawing sits mid-way
// along it, so the drawing reads as parked after the change -- as it does by
// the long way round, Remove Input, Prismatic, Add Input. Back to the start,
// where a change of type is allowed, before the way back.
await page.locator('button[aria-label="Return to start pose"]').first().click();
await page.waitForTimeout(700);
await select('A');
const startOfStroke = await state('A');
await pick('Revolute');
const backAgain = await state('A');
record(
  'a driven crank goes to Prismatic and back, driven and running throughout, one entry each',
  asSlide.slider &&
    asSlide.welded &&
    asSlide.input &&
    asSlide.ground &&
    !backAgain.slider &&
    !backAgain.welded &&
    backAgain.input &&
    backAgain.ground &&
    beforeTrip.runs &&
    backAgain.runs &&
    asSlide.entries - beforeTrip.entries === 1 &&
    backAgain.entries - startOfStroke.entries === 1,
  { beforeTrip, asSlide, startOfStroke, backAgain }
);

// ------------------------------------- 3b. where that reason opens, and what
//                                            it lets through
//
// Reported: the reason opened above whichever option was pointed at, so on the
// bottom row it lay over the top row -- and Material's tooltip panel takes the
// pointer, so the press meant for Revolute or Prismatic landed on the sentence.
// The rule now is the option's row: top row above the control, bottom row
// below it, and the panel lets the pointer through either way.
console.log('\nwhere a reason opens, and what it lets through');

/**
 * The two places the choice is drawn, as a selector each. The panel's track
 * carries the sliding pill as its first child, so its options start one later;
 * the card's grid has no pill.
 */
const PANEL_CHOICE = { cells: 'app-edit-panel segmented-block .cell', label: '.text', first: 2 };
const CARD_CHOICE = {
  cells: '#contextMenu .cm-choice__cell',
  label: '.cm-choice__label',
  first: 1,
};
const TYPE_NAMES = ['Revolute', 'Prismatic', 'Pin-in-slot', 'Welded'];

/** The open reason's box, against the four options' boxes. */
const tooltipOver = (grid) =>
  page.evaluate(({ cells: selector, label }) => {
    const surface = document.querySelector('.mat-mdc-tooltip');
    const panel = document.querySelector('.mat-mdc-tooltip-panel');
    if (!surface || !panel) return null;
    const tip = surface.getBoundingClientRect();
    const cells = [...document.querySelectorAll(selector)];
    return {
      side: (panel.className.match(/tooltip-panel-(above|below|left|right)\b/) ?? [])[1] ?? null,
      pointerEvents: getComputedStyle(panel).pointerEvents,
      // Every option the sentence is drawn over, by name: the rule is that
      // there are none.
      covered: cells
        .filter((cell) => {
          const box = cell.getBoundingClientRect();
          return (
            tip.left < box.right &&
            tip.right > box.left &&
            tip.top < box.bottom &&
            tip.bottom > box.top
          );
        })
        .map((cell) => cell.querySelector(label)?.textContent?.trim()),
      // And that every option still answers a press at its own centre, rather
      // than the tooltip answering for it.
      reachable: cells.every((cell) => {
        const box = cell.getBoundingClientRect();
        const on = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return cell.contains(on);
      }),
    };
  }, grid);

const centreOf = (grid, index) =>
  page.$eval(`${grid.cells}:nth-child(${index + grid.first})`, (cell) => {
    const box = cell.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });

/** Put the pointer on an option and wait for its reason to open. */
const point = async (grid, index) => {
  await page.mouse.move(4, 4);
  await page.waitForTimeout(300);
  const at = await centreOf(grid, index);
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(900);
};

/**
 * The movement the report describes: read why one option is grayed, then go
 * straight for another and press it, without waiting for the sentence to fade.
 * Where the press arrives is what comes back, because "the type changed" cannot
 * be asked of an option that is itself refused.
 */
const pressFrom = async (grid, from, to) => {
  await point(grid, from);
  await page.evaluate((selector) => {
    window.__landedOn = null;
    document.addEventListener(
      'mousedown',
      (event) => {
        const cell = event.target.closest?.(selector);
        window.__landedOn = cell
          ? [...document.querySelectorAll(selector)].indexOf(cell)
          : String(event.target.className || event.target.tagName).slice(0, 40);
      },
      true
    );
  }, grid.cells);
  const at = await centreOf(grid, to);
  // One hop and a press: the tooltip is still fading when the button goes down,
  // which is exactly when it used to be the thing under the pointer.
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(700);
  return page.evaluate(() => window.__landedOn);
};

// A grounded pin with one link: a weld would have nothing to fuse to, so
// Welded -- bottom row -- is the one grayed option. This is the reported case.
// D on the four-bar is that pin; asked at the start, where nothing else is
// refused.
await openFourBar();
await select('D');
const beforeDiagonal = await state('D');
const landedTop = await pressFrom(PANEL_CHOICE, 3, 1);
const afterDiagonal = await state('D');
record(
  'with the bottom row’s reason open, a press on the top row lands and the type changes',
  landedTop === 1 && afterDiagonal.slider === true && afterDiagonal.welded === true,
  { landedTop, beforeDiagonal, afterDiagonal }
);
await page.screenshot({ path: `${TIPS}/3-diagonal-press-landed.png` });

// Parked mid-cycle, every type but the one a joint has is refused, which puts
// a reason on both rows at once. A driven pin used to be the joint that did,
// and no longer is (#384).
await openFourBar();
await page.evaluate(() => ng.getComponent(document.querySelector('app-playback-bar')).stepBy(40));
await page.waitForTimeout(700);
await select('B');
const PANEL_SIDES = ['above', 'above', 'below', 'below'];
for (const index of [1, 2, 3]) {
  await point(PANEL_CHOICE, index);
  const seen = await tooltipOver(PANEL_CHOICE);
  record(
    `the panel’s reason for ${TYPE_NAMES[index]} opens ${PANEL_SIDES[index]} the control, over none of the four`,
    seen?.side === PANEL_SIDES[index] &&
      seen.covered.length === 0 &&
      seen.reachable === true &&
      seen.pointerEvents === 'none',
    seen
  );
  if (index === 1) await page.screenshot({ path: `${TIPS}/1-top-row-opens-above.png` });
  if (index === 3) await page.screenshot({ path: `${TIPS}/2-bottom-row-opens-below.png` });
}

// And the other way: parked, the top row's Prismatic is grayed, and a press
// on the row below it reaches the option rather than the sentence. Nothing
// changes there -- every other type is refused while parked -- so where the
// press arrived is what is asked.
await select('B');
const landedBottom = await pressFrom(PANEL_CHOICE, 1, 2);
record(
  'and with the top row’s reason open, a press on the bottom row reaches the option',
  landedBottom === 2,
  landedBottom
);

// The card asks the same question with the other geometry: its grid is 212px
// in a card of its own, so a reason opens outward, on the side its column is
// on. Opening them all to the right put the left column's reason over the
// right column, and a press meant for a value there landed on the sentence.
const cardAt = await page.locator('#joint_B').boundingBox();
await page.mouse.click(cardAt.x + cardAt.width / 2, cardAt.y + cardAt.height / 2, {
  button: 'right',
});
await page.locator('#contextMenu.show').waitFor();
await page.waitForTimeout(250);

const CARD_SIDES = ['left', 'right', 'left', 'right'];
for (const index of [1, 2, 3]) {
  await point(CARD_CHOICE, index);
  const seen = await tooltipOver(CARD_CHOICE);
  record(
    `the card’s reason for ${TYPE_NAMES[index]} opens ${CARD_SIDES[index]} of the card, over none of the four`,
    seen?.side === CARD_SIDES[index] &&
      seen.covered.length === 0 &&
      seen.reachable === true &&
      seen.pointerEvents === 'none',
    seen
  );
  if (index === 2) await page.screenshot({ path: `${TIPS}/4-card-left-column.png` });
}

const landedInCard = await pressFrom(CARD_CHOICE, 2, 1);
record(
  'and with the left column’s reason open, a press on the right column reaches the value',
  landedInCard === 1,
  landedInCard
);

// ----------------------------------------------------- 4. parked mid-cycle
console.log('\nthe same change, parked away from the start');
// A change of type is a structural edit, and docs/editing-rules.md refuses
// those away from the start pose: restructuring mid-cycle could leave a
// mechanism that no longer runs. So the choice stays readable and says why.
await openFourBar();
await page.evaluate(() => ng.getComponent(document.querySelector('app-playback-bar')).stepBy(40));
await page.waitForTimeout(700);
await select('B');
const parked = await state('B');
const parkedChoice = await choice();
const prismatic = parkedChoice?.options.find((one) => one.label === 'Prismatic');
record(
  'parked mid-cycle, the choice still shows Revolute and refuses the others with the way back',
  parked.atStart === false &&
    parkedChoice?.options.find((one) => one.chosen)?.label === 'Revolute' &&
    parkedChoice.options
      .filter((one) => !one.chosen)
      .every((one) => one.off && /parked mid-cycle/.test(one.reason ?? '')),
  { parked, parkedChoice }
);
await page
  .locator('app-edit-panel segmented-block button', { hasText: 'Prismatic' })
  .first()
  .click({ force: true });
await page.waitForTimeout(500);
const untouched = await state('B');
record(
  'and a press on a refused type changes nothing and adds no entry',
  prismatic?.off === true &&
    untouched.slider === false &&
    untouched.entries === parked.entries &&
    untouched.staged === null,
  { parked, untouched }
);

// ------------------------------------------------------------- 5. a group
console.log('\na group of joints takes a type in one press');
await openFourBar();
await page.evaluate(() => {
  const grid = ng.getComponent(document.querySelector('app-new-grid'));
  const active = grid.activeObjService;
  const joints = grid.mechanismSrv.joints;
  active.replacePartSelection(joints.find((one) => one.id === 'B'));
  active.togglePartSelection(joints.find((one) => one.id === 'C'));
});
await page.waitForTimeout(600);
const groupChoice = await choice('app-multi-edit-panel');
record(
  'the group panel offers the same choice, chosen where they agree',
  groupChoice?.label === 'Joint Type' &&
    groupChoice.options.find((one) => one.chosen)?.label === 'Revolute',
  groupChoice
);

const beforeGroup = await state('B');
await pick('Welded', 'app-multi-edit-panel');
const afterB = await state('B');
const afterC = await state('C');
record(
  'and one press welds every joint in it, in one entry',
  afterB.welded && afterC.welded && afterB.entries - beforeGroup.entries === 1,
  { beforeGroup, afterB, afterC }
);
await page.screenshot({ path: `${OUT}/4-group.png` });

// ------------------------------------------------------------- 6. the menu
console.log('\nthe same choice at the top of the joint’s card');
await openFourBar();
const atB = await page.locator('#joint_B').boundingBox();
await page.mouse.click(atB.x + atB.width / 2, atB.y + atB.height / 2, { button: 'right' });
await page.locator('#contextMenu.show').waitFor();
await page.waitForTimeout(250);
const card = await page.evaluate(() => {
  const grid = document.querySelector('#contextMenu .cm-choice');
  return {
    label: grid?.getAttribute('aria-label') ?? null,
    // A menu item, so the arrow keys reach it: a plain button in a CDK menu is
    // reachable by nothing at all.
    roles: [...(grid?.querySelectorAll('.cm-choice__cell') ?? [])].map((cell) =>
      cell.getAttribute('role')
    ),
    cells: [...(grid?.querySelectorAll('.cm-choice__cell') ?? [])].map((cell) => ({
      label: cell.querySelector('.cm-choice__label')?.textContent?.trim(),
      chosen: cell.classList.contains('cm-choice__cell--chosen'),
    })),
    rows: [...document.querySelectorAll('#contextMenu .cm-row__label')].map((one) =>
      one.textContent.trim()
    ),
  };
});
record(
  'the card opens with the choice, as menu items, and State has lost the two rows',
  card.label === 'Joint Type' &&
    card.roles.every((role) => role === 'menuitemradio') &&
    card.cells.find((one) => one.chosen)?.label === 'Revolute' &&
    !card.rows.some((label) => /^(Slider|Welded)$/.test(label)),
  card
);

// The reason the cells are menu items rather than the panel's control: inside
// a CDK menu the arrow keys reach nothing else, so a grid of plain buttons
// would be a choice no keyboard could make. The card opens with its first
// value focused and Down walks to the next -- with the card still standing,
// which is the half that was broken: a right-click selects what it opened on,
// so the arrows were a nudge that moved the joint behind the card and closed
// the card on the shortcut it had just fired.
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(300);
const reached = await page.evaluate(() => {
  const on = document.activeElement;
  return {
    role: on?.getAttribute('role') ?? null,
    cell: on?.classList.contains('cm-choice__cell') === true,
    text: on?.textContent?.trim().slice(0, 20) ?? null,
    standing: !!document.querySelector('#contextMenu.show'),
  };
});
record(
  'and the arrow keys walk its values, leaving the card standing',
  reached.cell === true && reached.role === 'menuitemradio' && reached.standing === true,
  reached
);
await page.locator('#contextMenu').screenshot({ path: `${OUT}/5-menu-keyboard.png` });

const beforeMenu = await state('B');
await page.locator('#contextMenu .cm-choice__cell', { hasText: 'Welded' }).first().click();
await page.waitForTimeout(700);
const fromMenu = await state('B');
record(
  'and a type chosen there lands, in one entry, like the panel’s',
  fromMenu.welded === true &&
    fromMenu.slider === false &&
    fromMenu.entries - beforeMenu.entries === 1,
  { beforeMenu, fromMenu }
);
await page.screenshot({ path: `${OUT}/5-menu.png` });

// --------------------------------------------------------- 7. the pill moves
console.log('\nthe pill slides between the rows it is chosen on');
await openFourBar();
await select('B');
// Its own directory: `filmstrip` clears the one it is given, and handed `OUT`
// it took the five screenshots the sections above had just made with it.
const film = filmstrip(page, `${OUT}/pill`, { x: 0, y: 60, width: 260, height: 300 });
await film.shot('pill-before');
await film.during(30, 8, 'pill', () => pick('Welded'));
await contactSheet(`${OUT}/pill/*pill*.png`, `${OUT}/sheet-pill.png`, 3);

record('nothing threw', errors.length === 0, errors.slice(0, 3));

await browser.close();
console.log(`\n${results.filter(([, ok]) => ok).length}/${results.length} checks passed`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
