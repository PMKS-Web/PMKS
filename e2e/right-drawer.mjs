/**
 * The right drawer against the view controls it stands over.
 *
 * Two measured facts, both reported by a reader pointing at the corner: the
 * drawer's card is exactly as wide as the view controls and shares their left
 * edge on every page, and its bottom stops one card gap above them -- also
 * when the tutorial is pinned above the page and the two do not fit, which is
 * when the frame used to scroll and the page ran under the controls.
 *
 *   PMKS_BASE_URL=<origin> node e2e/right-drawer.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';
import { inAngular } from './in-angular.mjs';
import { ALL_LINKAGES as payloads } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
/** The one gap: `$card-inset` in `left-tabs.vars.scss`. */
const GAP = 12;

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const browser = await chromium.launch();
const errors = [];
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (error) => errors.push(String(error)));

const load = async (height) => {
  await page.setViewportSize({ width: 1500, height });
  await page.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page).catch(() => undefined);
  await page.waitForTimeout(500);
};

const openTab = async (n) => {
  await inAngular(
    page,
    (n) => ng.getComponent(document.querySelector('app-right-panel')).constructor.tabClicked(n),
    n
  );
  await page.waitForTimeout(900);
};

const openTutorial = async () => {
  await page.locator('.topStrip .iconButton').first().click();
  await page
    .locator('.menuItem', { hasText: /Tutorial/ })
    .first()
    .click();
  await page.locator('app-tutorial-lessons action-card[data-lesson="four-bar"] button').click();
  const clear = page.getByRole('button', { name: 'Clear and Start', exact: true });
  if (await clear.isVisible({ timeout: 800 }).catch(() => false)) await clear.click();
  const tutorial = page.locator('app-tutorial-panel');

  // Build a runnable mechanism so the export card has content, with nothing
  // but the card's own Show Me How and Next.
  await tutorial.locator('.tutorialCard').waitFor();
  for (let press = 0; press < 40; press++) {
    if (await tutorial.locator('.doneCard').isVisible()) break;
    const next = tutorial.locator('.nextButton button');
    if (await next.isVisible()) await next.click();
    else await tutorial.getByRole('button', { name: 'Do this step for me', exact: true }).click();
    await page.waitForTimeout(300);
  }
  await tutorial.locator('.doneCard').waitFor();
};

/** The cards in the drawer and the view controls, as boxes. */
const geometry = () =>
  page.evaluate(() => {
    const box = (el) => {
      const b = el.getBoundingClientRect();
      return {
        left: Math.round(b.left),
        right: Math.round(b.right),
        top: Math.round(b.top),
        bottom: Math.round(b.bottom),
        width: Math.round(b.width),
        height: Math.round(b.height),
      };
    };
    const cards = [
      ...document.querySelectorAll('#rightPanel .tutorialSlot > *, #rightPanel .drawerPage > *'),
    ]
      // The close control is chrome, not a page, and it is matched by what it is
      // rather than what element it happens to be: it was a bare `<button>` until
      // it became a `close-button` block, and a tag-name filter quietly stopped
      // excluding it, which made a 32px square the widest thing on the page.
      .filter((el) => el.tagName !== 'BUTTON' && !el.classList.contains('closeDrawer'))
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        box: box(el),
        scrolls: [...el.querySelectorAll('*')].some(
          (inner) =>
            inner.scrollHeight > inner.clientHeight + 2 &&
            /auto|scroll/.test(getComputedStyle(inner).overflowY)
        ),
      }));
    return { cards, controls: box(document.querySelector('.viewControls')) };
  });

const sameColumn = (card, controls) => card.left === controls.left && card.right === controls.right;

// --- Every page is the view controls' width, on their left edge ----------------
await load(950);
for (const [name, tab] of [
  ['Settings', 1],
  ['Kinematic setup', 5],
  ['Export', 7],
]) {
  await openTab(tab);
  const { cards, controls } = await geometry();
  const card = cards[cards.length - 1];
  record(
    `${name} is as wide as the view controls and shares their edges`,
    sameColumn(card.box, controls),
    {
      card: card.box,
      controls,
    }
  );
}

// --- The export page with the tutorial pinned above it ------------------------
await load(950);
await openTutorial();
await openTab(7);
{
  const { cards, controls } = await geometry();
  const [tutorial, exportCard] = cards;
  record(
    'with the tutorial pinned, the export card still shares the controls’ column',
    cards.length === 2 &&
      sameColumn(tutorial.box, controls) &&
      sameColumn(exportCard.box, controls),
    { cards, controls }
  );
  record(
    'and its bottom stops one gap above the view controls',
    exportCard.box.bottom === controls.top - GAP,
    { bottom: exportCard.box.bottom, controlsTop: controls.top }
  );
  record('one gap between the two cards', exportCard.box.top - tutorial.box.bottom === GAP, {
    tutorialBottom: tutorial.box.bottom,
    exportTop: exportCard.box.top,
  });
  record(
    'the export card scrolls inside itself rather than the drawer scrolling',
    exportCard.scrolls &&
      (await page.evaluate(() => {
        const frame = document.querySelector('#rightPanel');
        return getComputedStyle(frame).overflowY !== 'auto' && frame.scrollTop === 0;
      })),
    exportCard
  );
  record(
    'the machine note is not ellipsed',
    await page.evaluate(() =>
      [...document.querySelectorAll('.mechNote')].every((n) => n.scrollWidth <= n.clientWidth + 1)
    )
  );
}

// --- A short window: both cards give way, neither past its floor ---------------
await load(700);
await openTutorial();
await openTab(7);
{
  const { cards, controls } = await geometry();
  const [tutorial, exportCard] = cards;
  record(
    'on a short window the export card still stops one gap above the controls',
    exportCard.box.bottom === controls.top - GAP,
    { bottom: exportCard.box.bottom, controlsTop: controls.top }
  );
  record(
    'the tutorial keeps at least 200px and the page at least 260px',
    tutorial.box.height >= 200 && exportCard.box.height >= 260,
    { tutorial: tutorial.box.height, page: exportCard.box.height }
  );
  record('both scroll inside themselves', tutorial.scrolls && exportCard.scrolls, cards);
}

// --- Help opens without its sections jumping ---------------------------------
//
// Angular holds a child's animation states back while a parent's animation
// runs, so inside the drawer's slide every section drew open and the closed
// ones snapped shut as it landed; and a section opening animated its side
// padding too, so Privacy's text re-wrapped on every frame.
{
  await load(950);
  /** One sample a frame for `ms`, of `read` run in the page. */
  const sampleFrames = (ms, read) =>
    page.evaluate(
      ({ ms, read }) =>
        new Promise((resolve) => {
          const probe = new Function(`return (${read})()`);
          const samples = [];
          const start = performance.now();
          const tick = () => {
            samples.push(probe());
            if (performance.now() - start < ms) requestAnimationFrame(tick);
            else resolve(samples);
          };
          requestAnimationFrame(tick);
        }),
      { ms, read: read.toString() }
    );
  const sectionContent = (title) => `() => {
    const section = [...document.querySelectorAll('app-help-panel collapsible-subsection')].find(
      (one) => one.querySelector('.panel-header__title')?.textContent.trim() === ${JSON.stringify(title)}
    );
    return section?.querySelector('.panel-content') ?? null;
  }`;
  await page.evaluate(() => document.querySelector('.helpButton')?.click());
  const glossary = await sampleFrames(
    450,
    `() => { const box = (${sectionContent('Glossary')})(); return box ? box.offsetHeight : -1; }`
  );
  const drawn = glossary.filter((height) => height >= 0);
  record(
    'Help slides in with Glossary closed on every frame',
    drawn.length > 3 && drawn.every((height) => height === 0),
    glossary
  );
  await page.locator('.panel-header__toggle', { hasText: 'Privacy' }).click({ noWaitAfter: true });
  const privacy = await sampleFrames(
    250,
    `() => {
      const box = (${sectionContent('Privacy')})();
      if (!box || box.offsetHeight < 2) return null;
      const text = box.querySelector('p') ?? box;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top - box.getBoundingClientRect().top)));
      return { lines: lines.size, left: getComputedStyle(box).paddingLeft };
    }`
  );
  const opening = privacy.filter(Boolean);
  record(
    "Privacy's text keeps its lines and its side padding while it opens",
    opening.length > 2 &&
      opening.every(
        (one) => one.lines === opening.at(-1).lines && one.left === opening.at(-1).left
      ),
    opening
  );
}

// --- What Help opens takes its place, never stands over it (#454, #407) --------
{
  await load(950);
  await openTab(3);
  record(
    'Help opens on Quick Start, with Send Feedback folded',
    await page.evaluate(() => {
      const open = (title) =>
        [...document.querySelectorAll('app-help-panel .panel-header__toggle')]
          .find((one) => one.textContent.includes(title))
          ?.getAttribute('aria-expanded');
      return open('Quick Start') === 'true' && open('Send Feedback') === 'false';
    })
  );
}

/** Whether something comes to pass, waited for rather than slept through. */
const settles = (locator, state) =>
  locator.waitFor({ state, timeout: 5000 }).then(
    () => true,
    () => false
  );

for (const [size, width, height] of [
  ['desktop', 1500, 950],
  ['phone', 390, 844],
]) {
  const help = page.locator('app-help-panel');
  // Through the project menu, the door to Help that both sizes have.
  const openHelp = async () => {
    await page.setViewportSize({ width, height });
    await page.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
    await waitForReady(page);
    await page.locator('.topStrip .iconButton').first().click();
    await page.locator('#helpButton').click();
    await help.waitFor();
  };

  await openHelp();
  await help.getByRole('button', { name: 'Tutorials', exact: true }).click();
  const lessons = page.locator('app-tutorial-lessons');
  record(
    `${size}: Tutorials takes the drawer from Help`,
    (await settles(help, 'detached')) && (await settles(lessons, 'visible'))
  );
  // Usable, not only drawn: a click fails if anything still stands over it.
  await lessons.locator('action-card[data-lesson="four-bar"] button').click();
  await page.getByRole('button', { name: 'Clear and Start', exact: true }).click();
  record(
    `${size}: and a lesson opens from there`,
    await settles(page.locator('app-tutorial-panel .tutorialCard'), 'visible')
  );

  await openHelp();
  await help.getByRole('button', { name: 'Mechanism Library', exact: true }).click();
  const library = page.locator('.libraryDialog');
  record(
    `${size}: the Mechanism Library opens with Help shut behind it`,
    (await settles(help, 'detached')) && (await settles(library, 'visible'))
  );
  await library.locator('#librarySearch').fill('zzzz');
  record(
    `${size}: its search answers`,
    await settles(library.getByText('Nothing in the library matches'), 'visible')
  );
  await library.getByRole('button', { name: 'Close the library' }).first().click();
  record(
    `${size}: and closing it leaves the grid, not Help`,
    (await settles(library, 'detached')) && (await help.count()) === 0
  );
}

record('nothing threw', errors.length === 0, errors.slice(0, 3));
await browser.close();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
