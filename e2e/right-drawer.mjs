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
  // Over a drawing the tutorial asks before clearing the grid.
  const clear = page.getByRole('button', { name: 'Clear and Start' });
  if (await clear.isVisible({ timeout: 1500 }).catch(() => false)) await clear.click();
  await page.waitForTimeout(700);
  // The clear leaves the export page nearly empty, and these checks are about a
  // page too long to fit. The tutorial's own four-bar, built through step 4,
  // fills it again and keeps the card pinned.
  for (let step = 0; step < 4; step++) {
    await page.locator('.doItButton').click();
    await page.waitForTimeout(3200);
  }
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

// --- Settings and Export hide an active tutorial and restore it on close ------
await load(950);
await openTutorial();
await openTab(1);
{
  const { cards, controls } = await geometry();
  const [settingsCard] = cards;
  record(
    'opening Settings while the tutorial is active shows only Settings',
    cards.length === 1 &&
      settingsCard?.tag === 'app-settings-panel' &&
      sameColumn(settingsCard.box, controls),
    { cards, controls }
  );
  record(
    'and does not flash a Resume Tutorial card while Settings is open',
    (await page.locator('.resumeCard').count()) === 0
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const afterClose = await geometry();
  const [restoredTutorial] = afterClose.cards;
  const lead = await page
    .locator('.cardLead')
    .innerText()
    .catch(() => '');
  record(
    'closing Settings restores the tutorial at the same step',
    afterClose.cards.length === 1 &&
      restoredTutorial?.tag === 'app-tutorial-panel' &&
      sameColumn(restoredTutorial.box, afterClose.controls) &&
      /Step 5 of 5/.test(lead),
    { cards: afterClose.cards, lead }
  );
}

await openTab(7);
{
  const { cards, controls } = await geometry();
  const [exportCard] = cards;
  record(
    'opening Export while the tutorial is active shows only Export in the controls’ column',
    cards.length === 1 &&
      exportCard?.tag === 'app-export-panel' &&
      sameColumn(exportCard.box, controls),
    { cards, controls }
  );
  record(
    'and its bottom stops one gap above the view controls',
    exportCard.box.bottom <= controls.top - GAP,
    { bottom: exportCard.box.bottom, controlsTop: controls.top }
  );
  record(
    'the drawer frame never scrolls',
    await page.evaluate(() => {
      const frame = document.querySelector('#rightPanel');
      return getComputedStyle(frame).overflowY !== 'auto' && frame.scrollTop === 0;
    }),
    exportCard
  );
  record(
    'the machine note is not ellipsed',
    await page.evaluate(() =>
      [...document.querySelectorAll('.mechNote')].every((n) => n.scrollWidth <= n.clientWidth + 1)
    )
  );
}

// --- A short window: Export stops one gap above controls and scrolls inside ----
await load(560);
await openTutorial();
await openTab(7);
{
  const { cards, controls } = await geometry();
  const [exportCard] = cards;
  record(
    'on a short window Export replaces the tutorial and stops one gap above the controls',
    cards.length === 1 &&
      exportCard?.tag === 'app-export-panel' &&
      exportCard.box.bottom === controls.top - GAP,
    { cards, controls }
  );
  record('the export card scrolls inside itself', exportCard.scrolls, exportCard);
  await page.locator('#rightPanel .closeDrawer').click();
  await page.waitForTimeout(500);
  const afterClose = await geometry();
  record(
    'closing Export on a short window restores the tutorial',
    afterClose.cards.length === 1 && afterClose.cards[0]?.tag === 'app-tutorial-panel',
    afterClose.cards
  );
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
  await page.locator('.panel-header__toggle', { hasText: 'Send Feedback' }).click();
  await page.waitForTimeout(400);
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

record('nothing threw', errors.length === 0, errors.slice(0, 3));
await browser.close();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
