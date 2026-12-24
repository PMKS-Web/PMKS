/**
 * Share Project says "Link copied" only when the link is on the clipboard.
 *
 * It used to say so whatever happened: the copy went through a scratch field
 * and `execCommand`, its answer was never read, and the success message came
 * next. A launch review reproduced it with the clipboard refused -- green
 * "Link copied", empty clipboard.
 *
 * Four ways the copy can go, each with a real link that is opened again to
 * prove it carries the drawing:
 *   1. the clipboard API takes it: "Link copied", the link is on the clipboard;
 *   2. both the API and `execCommand` refuse: no success message, a dialog
 *      shows the link selected, and the same link opens the same drawing;
 *   3. from that dialog, Copy Link tried again and allowed: it closes and says
 *      "Link copied" then, and not before;
 *   4. a browser with no clipboard API: the `execCommand` fallback copies, and
 *      only its own `true` earns the message.
 *
 * Run: PMKS_BASE_URL=http://localhost:4200 PMKS_PLAYWRIGHT_DIR=.. node e2e/share-project.mjs
 */
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync, writeFileSync } from 'node:fs';
import { openMechanism } from './app-ready.mjs';
import { startQuiet } from './quiet-start.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';

const OUT = 'artifacts/share-project';
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PMKS_BASE_URL ?? process.env.PMKS_URL ?? 'http://localhost:4200';
const DRAWING = `${BASE}/?${TEMPLATE_LINKAGES['4-Bar']}`;

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();

/**
 * A page whose clipboard misbehaves on cue.
 *
 * `window.__copy` decides, before every copy: `refuse` makes the clipboard API
 * reject and `execCommand('copy')` answer false (as a browser that blocks both
 * does); `noApi` takes the clipboard API away and leaves `execCommand` alone.
 * Whatever `execCommand` actually copies is caught from the copy event, since a
 * suite cannot read the system clipboard through it.
 */
async function arrive({ copy = 'allow', origin = BASE } = {}) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await startQuiet(context);
  await context.addInitScript((mode) => {
    window.__copy = mode;
    window.__copied = null;
    const api = navigator.clipboard;
    const write = api.writeText.bind(api);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get: () => (window.__copy === 'noApi' ? undefined : api),
    });
    api.writeText = (text) =>
      window.__copy === 'refuse'
        ? Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'))
        : write(text);
    const exec = document.execCommand.bind(document);
    document.execCommand = (command, ...rest) =>
      command === 'copy' && window.__copy === 'refuse' ? false : exec(command, ...rest);
    document.addEventListener('copy', () => {
      window.__copied = String(document.getSelection());
    });
  }, copy);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await openMechanism(page, DRAWING);
  return { context, page };
}

/** Joints, links (with masses), and forces: what a link has to carry to be the same drawing. */
const fingerprint = (page) =>
  page.evaluate(() => {
    const grid = window.ng.getComponent(document.querySelector('app-new-grid'));
    const srv = grid.mechanismSrv;
    const joints = srv.joints
      .map((joint) => `${joint.id}:${joint.x.toFixed(3)},${joint.y.toFixed(3)}`)
      .sort()
      .join(' ');
    const links = srv.links
      .map(
        (link) =>
          `${link.id}(${link.joints.map((j) => j.id).join(',')}):m=${Number(link.mass ?? 0).toFixed(3)}`
      )
      .sort()
      .join(' ');
    const forces = srv.forces
      .map(
        (f) =>
          `${f.id}@${f.link?.id ?? ''}:${Number(f.mag ?? 0).toFixed(3)}:${f.startCoord.x.toFixed(3)},${f.startCoord.y.toFixed(3)}->${f.endCoord.x.toFixed(3)},${f.endCoord.y.toFixed(3)}`
      )
      .sort()
      .join(' ');
    return `${joints} | ${links} | ${forces}`;
  });

const shareProject = async (page) => {
  await page.locator('.topStrip .iconButton').first().click();
  const menu = page.locator('.projectMenu');
  await menu.locator('.menuItem', { hasText: 'Share Project' }).click();
  await menu.waitFor({ state: 'detached' });
};

const linkCopied = (page) =>
  page.locator('.notification', { hasText: 'Link copied' }).filter({ visible: true }).count();

/** Open `url` in a fresh page of the same context and say whether it is the same drawing. */
async function opensTheDrawing(context, url, expected) {
  const page = await context.newPage();
  await openMechanism(page, url);
  const seen = await fingerprint(page);
  await page.close();
  return { same: seen === expected, seen };
}

const isLink = (text) =>
  typeof text === 'string' && text.startsWith(`${BASE}/?`) && text.length > BASE.length + 20;

// --- 1. the clipboard API takes it -------------------------------------------
{
  const { context, page } = await arrive();
  const expected = await fingerprint(page);
  await shareProject(page);
  const firstToast = page.locator('.notification', { hasText: 'Link copied' });
  await firstToast.waitFor();
  const firstToastEl = await firstToast.elementHandle();
  const text = await firstToast.innerText();
  check(
    'allowed: the message says the link is a snapshot',
    /later changes won.t update it/i.test(text),
    text
  );
  check('allowed: no fallback dialog', (await page.locator('app-project-link').count()) === 0);

  // Verify the first share actually populated the clipboard before the second
  // share overwrites it.
  const firstCopied = await page.evaluate(() => navigator.clipboard.readText());
  check(
    'allowed: the clipboard holds a project link',
    isLink(firstCopied),
    firstCopied.slice(0, 80)
  );
  const reopened = await opensTheDrawing(context, firstCopied, expected);
  check('allowed: the copied link opens the same drawing', reopened.same, reopened.seen);

  // Sharing twice in a row (well inside the 800 ms cooldown) replaces the first
  // toast and still confirms the copy. Wait for the replaced toast to detach
  // after its exit animation before asserting a single toast remains.
  await shareProject(page);
  await page.waitForFunction((el) => !el.isConnected, firstToastEl, { timeout: 3000 });
  await page.locator('.notification', { hasText: 'Link copied' }).waitFor();
  check('allowed: sharing twice quickly still shows "Link copied"', (await linkCopied(page)) === 1);
  const secondCopied = await page.evaluate(() => navigator.clipboard.readText());
  check(
    'allowed: second share still writes a project link',
    isLink(secondCopied),
    secondCopied.slice(0, 80)
  );
  await page.screenshot({ path: `${OUT}/1-copied.png` });
  await context.close();
}

// --- 2 and 3. both refuse, then Copy Link is allowed --------------------------
{
  const { context, page } = await arrive({ copy: 'refuse' });
  const expected = await fingerprint(page);
  await shareProject(page);
  const dialog = page.locator('app-project-link');
  await dialog.waitFor();
  await page.waitForTimeout(300);
  check('refused: no "Link copied"', (await linkCopied(page)) === 0);
  const field = dialog.getByRole('textbox', { name: 'Project link' });
  const shown = await field.inputValue();
  check('refused: the dialog shows a project link', isLink(shown), shown.slice(0, 80));
  const selection = await field.evaluate((el) => ({
    focused: document.activeElement === el,
    whole: el.selectionStart === 0 && el.selectionEnd === el.value.length,
    readonly: el.readOnly,
  }));
  check(
    'refused: the link is focused, read-only and wholly selected',
    selection.focused && selection.whole && selection.readonly,
    JSON.stringify(selection)
  );
  check(
    'refused: the dialog says the link is a snapshot',
    /later changes won.t update it/i.test(await dialog.innerText())
  );
  await page.screenshot({ path: `${OUT}/2-refused.png` });

  // Selected by hand and copied with the keyboard, as the dialog asks.
  await page.evaluate(() => (window.__copy = 'allow'));
  await field.click();
  await page.keyboard.press('ControlOrMeta+C');
  const byHand = await page.evaluate(() => navigator.clipboard.readText());
  check('refused: copying by hand takes the whole link', byHand === shown, byHand.slice(0, 80));
  const reopened = await opensTheDrawing(context, shown, expected);
  check('refused: the shown link opens the same drawing', reopened.same, reopened.seen);

  // Copy Link refused again says so and keeps the dialog.
  await page.evaluate(() => (window.__copy = 'refuse'));
  await dialog.getByRole('button', { name: 'Copy Link' }).click();
  await dialog.getByRole('status').filter({ hasText: 'Still not copied' }).waitFor();
  check('refused again: the dialog stays and says so', (await dialog.count()) === 1);
  check('refused again: still no "Link copied"', (await linkCopied(page)) === 0);
  await page.screenshot({ path: `${OUT}/2b-refused-again.png` });

  // And allowed this time: closes, and only now says "Link copied".
  await page.evaluate(() => (window.__copy = 'allow'));
  await page.evaluate(() => navigator.clipboard.writeText('stale'));
  await dialog.getByRole('button', { name: 'Copy Link' }).click();
  await page.locator('.notification', { hasText: 'Link copied' }).waitFor();
  check('retried: the dialog closes', (await dialog.count()) === 0);
  const retried = await page.evaluate(() => navigator.clipboard.readText());
  check('retried: the clipboard holds the same link', retried === shown, retried.slice(0, 80));
  await page.screenshot({ path: `${OUT}/3-retried.png` });
  await context.close();
}

// --- Done after a refusal never claims a copy (on a phone) --------------------
{
  const { context, page } = await arrive({ copy: 'refuse' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await shareProject(page);
  const dialog = page.locator('app-project-link');
  await dialog.waitFor();
  const box = await dialog.locator('xpath=ancestor::mat-dialog-container').boundingBox();
  check(
    'phone: the dialog fits the window',
    !!box && box.x >= 0 && box.x + box.width <= 390,
    JSON.stringify(box)
  );
  await page.waitForTimeout(500); // the menu's fade and the dialog's
  await page.screenshot({ path: `${OUT}/4-phone.png` });
  await dialog.getByRole('button', { name: 'Done' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  check('done: closing the dialog says nothing was copied', (await linkCopied(page)) === 0);
  await context.close();
}

// --- 4. no clipboard API: execCommand copies ----------------------------------
{
  const { context, page } = await arrive({ copy: 'noApi' });
  const expected = await fingerprint(page);
  await shareProject(page);
  await page.locator('.notification', { hasText: 'Link copied' }).waitFor();
  check('legacy: no fallback dialog', (await page.locator('app-project-link').count()) === 0);
  const copied = await page.evaluate(() => window.__copied);
  check('legacy: execCommand copied a project link', isLink(copied), String(copied).slice(0, 80));
  const reopened = await opensTheDrawing(context, copied, expected);
  check('legacy: that link opens the same drawing', reopened.same, reopened.seen);
  await context.close();
}

await browser.close();
writeFileSync(`${OUT}/report.json`, JSON.stringify(results, null, 2));
const failed = results.filter((one) => !one.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
