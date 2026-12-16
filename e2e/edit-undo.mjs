/**
 * One committed edit, one undo step — wherever the edit was typed.
 *
 * A canvas drag has always saved on release. Typed edits did not, unevenly:
 * some fields reached `updateMechanism(true)` and entered the history, and the
 * ones that re-pose through a drag did not. So typing a coordinate and pressing
 * Undo took back whichever gesture came before it — on a freshly opened
 * template, the template itself, which looks like the app throwing the work
 * away.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/edit-undo.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';
import { waitForReady } from './app-ready.mjs';

const ctx = await chromium.launchPersistentContext('/tmp/pmks-chrome-undo', {
  headless: true,
  viewport: { width: 1600, height: 1000 },
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

const load = async (id) => {
  await page.goto(`${BASE}/?${payloads[id]}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
};

/** Every joint's drawn center, which is what an edit is supposed to move. */
const pose = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[id^="joint_"]')]
      .map((node) => {
        const box = node.getBoundingClientRect();
        return `${node.id}:${Math.round(box.x)},${Math.round(box.y)}`;
      })
      .join('|')
  );

const undoEnabled = () =>
  page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((n) => /Undo/.test(n.textContent));
    return button ? !button.disabled : null;
  });

const clickUndo = async () => {
  // Never wait on a disabled Undo: if the edit before it did not enter the
  // history, that is the finding, and blocking here hides it behind a timeout.
  if ((await undoEnabled()) !== true) return false;
  await page.click('text=Undo');
  await page.waitForTimeout(900);
  return true;
};

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok, detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

/**
 * Type into a labeled field of the Edit panel and commit it.
 *
 * Three shapes to look through: a single `input-block` labels its own row, a
 * `dual-input-block` (joint X/Y, distance to joints) labels each of its two
 * fields separately inside one row, and the link's `hold-field-block` stacks
 * "Link Length" and "Link Angle" as a labeled field each -- asked for by the
 * short name the pair used to carry, so the calls below read the same.
 */
async function typeInPanel(label, text) {
  const handle = await page.evaluateHandle((want) => {
    for (const block of document.querySelectorAll('#input-block')) {
      if (block.querySelector('.label')?.textContent?.trim() === want) {
        return block.querySelector('input');
      }
    }
    for (const field of document.querySelectorAll('#hold-field-block .field')) {
      const named = field.querySelector('.label')?.textContent?.trim();
      if (named === want || named === `Link ${want}`) return field.querySelector('input');
    }
    for (const block of document.querySelectorAll('#dual-input-block')) {
      const labels = [...block.querySelectorAll('.label')];
      const inputs = [...block.querySelectorAll('input')];
      // The first label names the pair; the rest name one field each.
      const at = labels.slice(1).findIndex((l) => l.textContent.trim() === want);
      if (at >= 0 && inputs[at]) return inputs[at];
    }
    return null;
  }, label);
  const field = handle.asElement();
  if (!field) return false;
  await field.click({ clickCount: 3 });
  await field.type(text);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  return true;
}

// --- a joint coordinate, typed in the Edit panel ---------------------------
await load('4-Bar');
const jointNode = await page.$('[id^="joint_"]');
await jointNode.click();
await page.waitForTimeout(700);
const beforeJoint = await pose();
const typedX = (await typeInPanel('X', '1.5')) || (await typeInPanel('Joint Position', '1.5'));
const movedJoint = (await pose()) !== beforeJoint;
record('typing a joint coordinate moves it', typedX && movedJoint, { typedX, movedJoint });
record('and enables Undo', (await undoEnabled()) === true, {});
await clickUndo();
record('one undo puts it back, and no more', (await pose()) === beforeJoint, {
  restored: (await pose()) === beforeJoint,
});

// --- a link length, typed in the Edit panel --------------------------------
await load('4-Bar');
const linkNode = await page.$('#linkHolder path.link-default');
if (linkNode) {
  const box = await linkNode.boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForTimeout(700);
  const beforeLink = await pose();
  const typedLength = (await typeInPanel('L', '2.5')) || (await typeInPanel('Length', '2.5'));
  const movedLink = (await pose()) !== beforeLink;
  if (typedLength && movedLink) {
    record('typing a link length moves the linkage', true, {});
    await clickUndo();
    record('one undo puts the link back', (await pose()) === beforeLink, {});
  } else {
    record('typing a link length moves the linkage', false, { typedLength, movedLink });
  }
}

// --- a coordinate typed into the linkage table -----------------------------
await load('Cylinder_Boom');
await page.click('text=Debug').catch(() => undefined);
await page.waitForTimeout(800);
const beforeTable = await pose();
const cells = await page.$$('table input');
if (cells.length > 1) {
  // Index 0 is the joint's name; index 1 is its x.
  await cells[1].click({ clickCount: 3 });
  await cells[1].type('0.5');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  record('a table edit enables Undo', (await undoEnabled()) === true, {});
  record(
    'and the cylinder survives it',
    (await page.evaluate(() => document.querySelectorAll('.cylinder-mark').length)) === 1,
    {}
  );
  await clickUndo();
  record('one undo puts the table edit back', (await pose()) === beforeTable, {});
}

// --- a .pmks file opened from the project menu ------------------------------
// Opening a file is one undo entry, and the state a refresh comes back to. A
// file that will not open -- corrupt, or never a mechanism -- changes nothing:
// not the drawing, not the history, not what a refresh restores.
const jointIds = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[id^="joint_"]')]
      .map((node) => node.id)
      .sort()
      .join(',')
  );
const redoEnabled = () =>
  page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((n) => /Redo/.test(n.textContent));
    return button ? !button.disabled : null;
  });
const toastSays = (text) => page.evaluate((want) => document.body.innerText.includes(want), text);
const openFile = async (name, contents) => {
  await page.locator('[aria-label="Project menu"]').click();
  await page
    .locator('#projectMenu input[type=file]')
    .setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(contents) });
  await waitForReady(page);
  await page.waitForTimeout(600);
};

await load('4-Bar');
const fourBar = await jointIds();
await openFile('watt.pmks', payloads['Watt_I']);
const watt = await jointIds();
record('opening a file replaces the drawing', watt !== fourBar && watt.split(',').length > 4, {
  fourBar,
  watt,
});
record('and says it loaded', await toastSays('Mechanism loaded.'), {});
record('and enables Undo', (await undoEnabled()) === true, {});
await clickUndo();
record('one undo brings the previous drawing back', (await jointIds()) === fourBar, {
  now: await jointIds(),
});
await page.click('text=Redo');
await waitForReady(page);
record('and redo brings the file back', (await jointIds()) === watt, { now: await jointIds() });

await page.click('[id^="joint_"]');
await page.waitForTimeout(700);
const opened = await pose();
const typedAfterOpen = await typeInPanel('X', '1.5');
record('the first edit after opening moves a joint', typedAfterOpen && (await pose()) !== opened, {
  typedAfterOpen,
});
await clickUndo();
record('and one undo returns to the opened file, not before it', (await pose()) === opened, {});

for (const [name, contents, what] of [
  ['broken.pmks', 'this is not a mechanism', 'a corrupt file'],
  ['tracking.pmks', 'utm_source=mail&utm_medium=link', 'a file that was never a mechanism'],
  ['partial.pmks', payloads['Cylinder_Boom'], 'a failure after the builder installed the joints'],
]) {
  if (name === 'partial.pmks') {
    await page.evaluate(() => {
      const service = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
      const original = service.replaceTraceSwitches;
      service.replaceTraceSwitches = function () {
        service.replaceTraceSwitches = original;
        throw new Error('Simulated failure restoring traces');
      };
    });
  }
  await openFile(name, contents);
  record(
    `${what} leaves the drawing alone`,
    (await jointIds()) === watt && (await pose()) === opened,
    {
      now: await jointIds(),
    }
  );
  record(
    `${what} says it did not open, not that it loaded`,
    !(await toastSays('Mechanism loaded.')) && (await toastSays('That file could not be opened')),
    {}
  );
  record(
    `${what} leaves the history alone`,
    (await undoEnabled()) === true && (await redoEnabled()) === true,
    { undo: await undoEnabled(), redo: await redoEnabled() }
  );
}

await page.reload({ waitUntil: 'domcontentloaded' });
await waitForReady(page);
record('a refresh comes back to the opened file', (await jointIds()) === watt, {
  now: await jointIds(),
});

record('nothing threw', errors.length === 0, errors.slice(0, 2));
await ctx.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
