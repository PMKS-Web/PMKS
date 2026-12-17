/**
 * Every control the keyboard reaches wears the app's ring, and nothing wears
 * one after a mouse click.
 *
 * Reported on PR #397: a gold box round an analysis row, in a screen recording
 * from a Windows machine. It was the browser's own focus ring. A control with
 * no ring of its own shows that one, and some browsers color it with the
 * operating system's accent, so on that machine every such control lit up
 * gold. Tabbing through the app found more than a dozen kinds of them -- the
 * project menu, the view controls, the whole playback bar, the overview's
 * section headers -- and found the title bar's Rename and Delete drawing
 * nothing at all: fifteen rules named a `--focus-ring` token that had never
 * been defined, and a declaration naming an undefined variable is dropped
 * whole. Material's buttons drew nothing either, because Material takes their
 * outline away for a focus indicator this app switches off.
 *
 * The sweep tabs through each state and asks each stop two things: is the
 * outline the browser's (`auto`), and does focusing it change anything at all.
 * A ring drawn on a wrapper -- an input's field, a switch's halo -- changes the
 * wrapper rather than the element, so the second question looks one level up
 * as well.
 *
 * Run: node e2e/focus-rings.mjs
 */
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { mkdirSync, writeFileSync } from 'node:fs';
import { waitForReady } from './app-ready.mjs';
import { startQuiet } from './quiet-start.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';

const OUT = 'artifacts/focus-rings';
mkdirSync(OUT, { recursive: true });
const BASE = process.env.PMKS_BASE_URL ?? process.env.PMKS_URL ?? 'http://localhost:4200';
const FOUR_BAR = `${BASE}/?${TEMPLATE_LINKAGES['4-Bar']}`;

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const errors = [];

/** A window nobody has touched, so the first click is the first interaction. */
async function arrive(url = FOUR_BAR) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await startQuiet(context);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await page.waitForTimeout(400);
  return { context, page };
}

/** The focused element, and what it and its parent look like with focus. */
const focusedNow = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const look = (node) => {
      const s = getComputedStyle(node);
      const after = getComputedStyle(node, '::after');
      return [
        s.outlineStyle,
        s.outlineWidth,
        s.boxShadow,
        s.backgroundColor,
        s.borderColor,
        after.content,
        after.borderColor,
      ].join('|');
    };
    const name = (
      el.getAttribute('aria-label') ||
      el.textContent ||
      el.getAttribute('placeholder') ||
      ''
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    const where = [el, el.parentElement]
      .map(
        (n) =>
          n.tagName.toLowerCase() +
          [...n.classList]
            .filter((c) => !c.startsWith('ng-'))
            .slice(0, 2)
            .map((c) => '.' + c)
            .join('')
      )
      .join(' < ');
    return {
      key: where + '|' + name,
      name: name || where,
      visible: el.matches(':focus-visible'),
      browserRing: getComputedStyle(el).outlineStyle === 'auto',
      self: look(el),
      parent: el.parentElement ? look(el.parentElement) : '',
    };
  });

/** What the focused element and its parent look like without focus. */
const unfocusedLook = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    const look = (node) => {
      const s = getComputedStyle(node);
      const after = getComputedStyle(node, '::after');
      return [
        s.outlineStyle,
        s.outlineWidth,
        s.boxShadow,
        s.backgroundColor,
        s.borderColor,
        after.content,
        after.borderColor,
      ].join('|');
    };
    el.blur();
    const out = { self: look(el), parent: el.parentElement ? look(el.parentElement) : '' };
    el.focus();
    return out;
  });

/** Tab until the stops repeat, and sort them into what they draw. */
async function sweep(page, state) {
  await page.evaluate(() => document.activeElement?.blur?.());
  const seen = new Set();
  const browserRings = [];
  const invisible = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(40);
    const on = await focusedNow(page);
    if (!on) continue;
    if (seen.has(on.key)) break;
    seen.add(on.key);
    if (!on.visible) continue;
    if (on.browserRing) {
      browserRings.push(on.name);
      continue;
    }
    // Transitions would make the unfocused look a half-way frame.
    await page.waitForTimeout(160);
    const focused = await focusedNow(page);
    const off = await unfocusedLook(page);
    if (focused.self === off.self && focused.parent === off.parent) invisible.push(on.name);
  }
  check(
    `${state}: no stop shows the browser's own ring`,
    browserRings.length === 0,
    browserRings.join(', ')
  );
  check(
    `${state}: every stop shows something when focused`,
    invisible.length === 0,
    invisible.join(', ')
  );
  check(`${state}: the sweep reached the panel`, seen.size >= 8, `${seen.size} stops`);
}

try {
  const { context, page } = await arrive();

  check(
    'the focus ring token is defined',
    (await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--focus-ring').trim()
    )) !== ''
  );

  await sweep(page, 'Edit, nothing selected');

  await page.locator('#linkHolder path:not([data-com-mark] *)').nth(1).click({ force: true });
  await page
    .getByRole('button', { name: /Kinematic Analysis/ })
    .first()
    .click();
  await page.waitForTimeout(800);
  await sweep(page, 'Kinematic Analysis, a link selected');

  // The row from the report: keyboard focus draws the app's ring, in the
  // gutter beside the row rather than the browser's round its edge.
  await page.keyboard.press('Shift');
  const row = page.locator('.graphHeader').first();
  await row.focus();
  await page.waitForTimeout(150);
  const ring = await row.evaluate((el) => {
    const after = getComputedStyle(el, '::after');
    return {
      outline: getComputedStyle(el).outlineStyle,
      border: after.borderTopStyle,
      width: after.borderTopWidth,
    };
  });
  check(
    'an analysis row wears the app ring under the keyboard',
    ring.outline === 'none' && ring.border === 'solid' && ring.width === '2px',
    JSON.stringify(ring)
  );
  const box = await row.boundingBox();
  await page.screenshot({
    path: `${OUT}/graph-row.png`,
    clip: { x: box.x - 12, y: box.y - 8, width: box.width + 24, height: box.height + 16 },
  });
  await context.close();

  // A mouse click is not keyboard work, and the first click after a load is
  // the one a browser most often mistakes for it.
  const clicks = {
    'an analysis row': async (p) => {
      await p.locator('#linkHolder path:not([data-com-mark] *)').nth(1).click({ force: true });
      await p
        .getByRole('button', { name: /Kinematic Analysis/ })
        .first()
        .click();
      await p.waitForTimeout(600);
      await p.locator('.graphHeader').first().click();
    },
    'a section header': (p) => p.locator('.sectionHeader').first().click(),
    Play: (p) => p.getByRole('button', { name: 'Play' }).first().click(),
    'Zoom In': (p) => p.getByRole('button', { name: 'Zoom In' }).first().click(),
    'the units button': (p) => p.locator('app-bottombar button').last().click(),
    'a mode tab': (p) =>
      p
        .getByRole('button', { name: /Kinematic Analysis/ })
        .first()
        .click(),
  };
  for (const [what, click] of Object.entries(clicks)) {
    const fresh = await arrive();
    await click(fresh.page);
    await fresh.page.waitForTimeout(400);
    const after = await fresh.page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return 'nothing focused';
      const s = getComputedStyle(el);
      const after = getComputedStyle(el, '::after');
      const drawn =
        (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) ||
        (after.content !== 'none' &&
          after.borderTopStyle === 'solid' &&
          el.matches(':focus-visible'));
      return drawn
        ? `ringed ${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`
        : 'no ring';
    });
    check(`clicking ${what} on a fresh page leaves no ring`, !after.startsWith('ringed'), after);
    await fresh.context.close();
  }
} finally {
  check('no browser exceptions', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exitCode = failed ? 1 : 0;
}
