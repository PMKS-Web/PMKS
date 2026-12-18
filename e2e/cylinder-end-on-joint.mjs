/**
 * Ending the cylinder gesture on a joint attaches the rod there.
 *
 * The second click of Add Cylinder used to land the rod's far end on the grid
 * wherever it fell, joint or no joint under it, so a ram aimed at a pin ended
 * standing on top of a pin it did not touch. Now a click on a joint folds the
 * rod's end into that joint, through the same merge a mount dragged onto a
 * joint goes through, so every refusal that merge has this has too.
 *
 *   PMKS_PLAYWRIGHT_DIR=<dir> PMKS_BASE_URL=<origin> node e2e/cylinder-end-on-joint.mjs
 */
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';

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

/** Model-space point to screen, through the layer the mechanism is drawn in. */
const toScreen = (x, y) =>
  page.evaluate(
    ([modelX, modelY]) => {
      const m = document.querySelector('#linkHolder').getScreenCTM();
      return { x: modelX * m.a + modelY * m.c + m.e, y: modelX * m.b + modelY * m.d + m.f };
    },
    [x, y]
  );

const drawing = () =>
  page.evaluate(() => {
    const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    const joint = (id) => srv.joints.find((one) => one.id === id);
    return {
      joints: srv.joints.map((one) => one.id),
      links: srv.links.map((one) => one.id),
      cylinders: srv.sealedStructures().map((sealed) => ({
        mount: sealed.mountA?.id,
        rodFar: sealed.mountB?.id,
      })),
      linksAtC: joint('C')?.links.map((one) => one.id),
    };
  });

/** Start Add Cylinder from the grid at a screen point. */
async function startCylinderAt(on) {
  await page.mouse.move(on.x, on.y);
  await page.mouse.click(on.x, on.y, { button: 'right' });
  await page.waitForTimeout(600);
  const started = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#contextMenu .cm-row')];
    const item = rows.find(
      (node) => node.querySelector('.cm-row__label')?.textContent?.trim() === 'Cylinder'
    );
    if (!item || item.classList.contains('cm-row--off')) {
      return { ok: false, rows: rows.map((row) => row.textContent?.trim()) };
    }
    item.click();
    return { ok: true };
  });
  await page.waitForTimeout(300);
  return started;
}

await page.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Edit' }).click();
await page.waitForTimeout(400);

const before = await drawing();
const c = await page.evaluate(() => {
  const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  const joint = srv.joints.find((one) => one.id === 'C');
  return { x: joint.x, y: joint.y };
});
// Well away from the four-bar, on empty grid below and to the right of C:
// measured on the screen, because the drawing's own units say nothing about
// how big a joint's hitbox is.
const onC = await toScreen(c.x, c.y);
// Below the lowest joint on the screen and a little left of C, clear of the
// bars and of the transport card along the bottom of the window.
const lowest = await page.evaluate(() =>
  Math.max(
    ...[...document.querySelectorAll('#jointHolder svg')].map(
      (node) => node.getBoundingClientRect().bottom
    )
  )
);
const from = { x: onC.x - 120, y: Math.min(lowest + 160, 780) };
const started = await startCylinderAt(from);
record('Add Cylinder starts from the grid', started.ok, { from, onC, started });
record(
  'and from the grid rather than a part',
  await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    return !grid.cylinderCreateOn && !grid.cylinderCreateAt;
  })
);

// The second click, on joint C itself.
await page.mouse.move(onC.x, onC.y, { steps: 10 });
await page.waitForTimeout(200);
await page.locator('#jointHolder svg').nth(2).click({ force: true });
await page.waitForTimeout(900);

const after = await drawing();
record('a cylinder was made', after.cylinders.length === before.cylinders.length + 1, after);
const made = after.cylinders.find(
  (one) => !before.cylinders.some((was) => was.mount === one.mount && was.rodFar === one.rodFar)
);
record('its rod ends at joint C, the joint the click landed on', made?.rodFar === 'C', {
  made,
  after,
});
record(
  'so C holds one more link than it did, the rod',
  (after.linksAtC?.length ?? 0) === (before.linksAtC?.length ?? 0) + 1,
  { before: before.linksAtC, after: after.linksAtC }
);
record(
  'and no free end was left standing on top of it',
  after.joints.length === before.joints.length + 3,
  { before: before.joints, after: after.joints }
);

// Ended on a joint closer than the smallest cylinder (#369): neither end is
// free to lengthen, so it used to build at the smallest size with the rod
// squeezed under its floor while the ghost showed a longer part. It is refused
// now: no ghost, a refused ring on the joint, the pill and the snackbar saying
// why, nothing built or saved, and the gesture still open for a farther click.
await page.goto(`${BASE}/?${payloads['4-Bar']}`, { waitUntil: 'domcontentloaded' });
await waitForReady(page);
await page.locator('.tabButton', { hasText: 'Edit' }).click();
await page.waitForTimeout(400);
const jointOnScreen = (id) =>
  page.evaluate((wanted) => {
    const box = document.querySelector(`#joint_${wanted}`).getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }, id);
const menuRow = async (at, label) => {
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page.waitForTimeout(500);
  const found = await page.evaluate((wanted) => {
    const row = [...document.querySelectorAll('#contextMenu .cm-row')].find(
      (node) => node.querySelector('.cm-row__label')?.textContent?.trim() === wanted
    );
    row?.click();
    return !!row;
  }, label);
  await page.waitForTimeout(300);
  return found;
};
/** What the canvas shows and holds while a short gesture hovers its joint. */
const shortState = () =>
  page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const srv = grid.mechanismSrv;
    const pill = document.querySelector('.creationPill')?.getBoundingClientRect();
    return {
      pillFits: !!pill && pill.left >= 0 && pill.right <= innerWidth,
      ghost: !!grid.cylinderPreview,
      ghostDrawn: !!document.querySelector('.cylinder-preview'),
      refusedRing: !!document.querySelector('circle.snapRefused'),
      yellowRing: !!document.querySelector('circle.snapTarget'),
      pill: grid.creationDimensionPill?.label,
      creating: !!grid.cylinderCreateStart,
      joints: srv.joints.length,
      cylinders: srv.sealedStructures().length,
      url: grid.saveHistoryService.urlGenerationService.generateUrlQuery(),
      canUndo: grid.saveHistoryService.canUndo(),
      said: grid.notify.live.map((one) => one.text),
    };
  });
// A separate bar EF starting near C, well inside the smallest cylinder's span
// (about 136px at this zoom) but clear of C's hitbox. Keep EF itself
// short enough to check the preview on two pins of the same bar too.
const shortC = await jointOnScreen('C');
const nearC = { x: shortC.x + 85, y: shortC.y };
await menuRow(nearC, 'Link');
await page.mouse.move(nearC.x, nearC.y + 90, { steps: 5 });
await page.mouse.click(nearC.x, nearC.y + 90);
await page.waitForTimeout(800);
const near = await page.evaluate(() => {
  const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  const c = srv.joints.find((joint) => joint.id === 'C');
  const e = srv.joints.find((joint) => joint.id === 'E');
  return e && { x: e.x, y: e.y, gap: Math.hypot(e.x - c.x, e.y - c.y) };
});
record('a bar EF is drawn beside C for the short case', !!near, near);
const onE = await jointOnScreen('E');
const artifacts = process.env.PMKS_ARTIFACTS_DIR ?? 'artifacts/cylinder-end-on-joint';

/** One short gesture: start it, hover its joint, click it, and read both moments. */
async function shortGesture(name, begin, endOn) {
  const begun = await begin();
  await page.mouse.move(endOn.x, endOn.y, { steps: 8 });
  await page.waitForTimeout(300);
  const hover = await shortState();
  await page.screenshot({ path: `${artifacts}/${name}-hover.png` }).catch(() => {});
  await page.mouse.click(endOn.x, endOn.y);
  await page.waitForTimeout(700);
  const clicked = await shortState();
  await page.screenshot({ path: `${artifacts}/${name}-clicked.png` }).catch(() => {});
  return { begun, hover, clicked };
}

/**
 * Escape abandons an open creation gesture. The snackbar is cleared too: it
 * stays quiet while the same message is on screen, so the next case's refusal
 * would otherwise be read off the last one's.
 */
const cancelGesture = async () => {
  await page.keyboard.press('Escape');
  await page.evaluate(() =>
    ng.getComponent(document.querySelector('app-new-grid')).notify.dismissAll()
  );
  await page.waitForTimeout(300);
};

const cases = [
  ['joint E to adjacent F', () => menuRow(onE, 'Cylinder'), await jointOnScreen('F')],
  ['joint C to joint E', () => menuRow(shortC, 'Cylinder'), onE],
  ['joint E to joint C', () => menuRow(onE, 'Cylinder'), shortC],
  [
    'empty grid to joint C',
    // Above C, clear of BC and of E's reach, and inside the smallest span.
    async () =>
      (await menuRow({ x: shortC.x - 40, y: shortC.y - 80 }, 'Cylinder')) &&
      (await page.evaluate(() => {
        const grid = ng.getComponent(document.querySelector('app-new-grid'));
        return !grid.cylinderCreateOn && !grid.cylinderCreateAt;
      })),
    shortC,
  ],
];
const { mkdirSync } = await import('node:fs');
mkdirSync(artifacts, { recursive: true });
for (const [name, begin, endOn] of cases) {
  const before = await shortState();
  const slug = name.replaceAll(' ', '-');
  const { begun, hover, clicked } = await shortGesture(slug, begin, endOn);
  record(`${name}: the gesture starts where it should`, begun, { begun });
  record(
    `${name}: no ghost promises a part, and the joint wears the refused ring`,
    !hover.ghost && !hover.ghostDrawn && hover.refusedRing && !hover.yellowRing,
    hover
  );
  record(
    `${name}: the full minimum length is visible`,
    hover.pillFits && /^Too close.*Minimum [0-9]/.test(hover.pill ?? ''),
    hover
  );
  record(
    `${name}: the click builds and saves nothing`,
    clicked.joints === before.joints &&
      clicked.cylinders === before.cylinders &&
      clicked.url === before.url &&
      clicked.canUndo === before.canUndo,
    { before, clicked }
  );
  record(
    `${name}: and says why`,
    clicked.said.some((text) => /too close for a cylinder/.test(text)),
    clicked.said
  );
  record(`${name}: the gesture stays open`, clicked.creating, clicked);
  await cancelGesture();
}

// A free end is still lengthened as designed: the same start on C, ended on
// empty grid at the same short distance, builds a full-size part.
const beforeFree = await shortState();
await menuRow(shortC, 'Cylinder');
const freeEnd = { x: shortC.x, y: shortC.y + 60 };
await page.mouse.move(freeEnd.x, freeEnd.y, { steps: 6 });
await page.waitForTimeout(200);
const freeHover = await shortState();
await page.mouse.click(freeEnd.x, freeEnd.y);
await page.waitForTimeout(900);
const freeBuilt = await page.evaluate(() => {
  const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
  return srv.sealedStructures().map((one) => ({ base: one.mountA.id, rodEnd: one.mountB.id }));
});
record(
  'a short gesture from C to free grid still shows its ghost and builds',
  freeHover.ghost && freeBuilt.length === beforeFree.cylinders + 1,
  { freeHover, freeBuilt }
);
record(
  'with the rod end on C',
  freeBuilt.some((one) => one.rodEnd === 'C'),
  freeBuilt
);

record('nothing threw', errors.length === 0, errors.slice(0, 2));
await browser.close();
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
