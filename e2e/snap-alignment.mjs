/**
 * Squaring a drag up with its neighbors -- and only where it is asked for.
 *
 * A joint dragged nearly level with another one is pulled level, with a guide
 * line saying which one. A whole body dragged by its middle is not: both helps
 * act on the joint the body is named from rather than on the point under the
 * hand, so the guide named a neighbor the reader had not aimed at and the body
 * stepped sideways to put one of its several joints on a grid corner.
 *
 * What must hold:
 *
 *   - Dragging a bar by its body lands it where the cursor let go, with no
 *     guide drawn and no grid corner sought.
 *   - Dragging a ram by its body does the same.
 *   - A mount, which is a joint the reader has hold of, still squares up --
 *     against its own far mount included, which is what stands a ram at a
 *     right angle.
 *   - Option suspends that, and the settings toggle turns it off entirely.
 *
 *   PMKS_BASE_URL=<origin> node e2e/snap-alignment.mjs
 */

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
import { waitForReady } from './app-ready.mjs';

const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';
import { inAngular } from './in-angular.mjs';

const results = [];
const record = (what, ok, detail) => {
  results.push([what, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ' — ' + JSON.stringify(detail)}`);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

const load = async (payload) => {
  await page.goto(`${BASE}/?${payload}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
};

const joints = () =>
  page.evaluate(() =>
    Object.fromEntries(
      ng
        .getComponent(document.querySelector('app-new-grid'))
        .mechanismSrv.joints.map((joint) => [joint.id, { x: joint.x, y: joint.y }])
    )
  );

/** Model units to screen pixels, so a drag can be aimed at an axis. */
const perUnit = () =>
  page.evaluate(() => {
    const svg = document.querySelector('#canvas') ?? document.querySelector('svg');
    return Math.abs(svg.querySelector('g').getScreenCTM().a);
  });

/**
 * Drag a body so its reference joint arrives a whisker off a target's axis.
 *
 * Aimed rather than arbitrary: this is the drag that used to be caught, so it
 * is the one that proves it no longer is. Three model units short of level is
 * well inside what the snap's reach used to be.
 */
const dragBodyToward = async (grabSelector, referenceId, targetId, axis, { holdOption } = {}) => {
  const before = await joints();
  const scale = await perUnit();
  const reference = before[referenceId];
  const target = before[targetId];
  const box = await page.locator(grabSelector).first().boundingBox();
  // Land three model units short of level, well inside the snap's reach.
  const wantX = axis === 'x' ? target.x - 3 : reference.x;
  const wantY = axis === 'y' ? target.y - 3 : reference.y;
  const dx = (wantX - reference.x) * scale;
  const dy = -(wantY - reference.y) * scale;

  // Three units can be only a couple of pixels on a large drawing, which the
  // canvas takes for a wobbly click rather than a drag. So pull the body well
  // away from level first, then bring it in: the drag has begun, and the
  // approach still sweeps through the snap's reach to the same release point.
  const leadIn = 12;
  const away = { x: axis === 'x' ? -leadIn : 0, y: axis === 'y' ? leadIn : 0 };
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  if (holdOption) await page.keyboard.down('Alt');
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + away.x, startY + away.y);
  await page.waitForTimeout(35);
  let guides = 0;
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(
      startX + away.x + ((dx - away.x) * step) / 12,
      startY + away.y + ((dy - away.y) * step) / 12
    );
    await page.waitForTimeout(35);
    guides = Math.max(
      guides,
      await page.evaluate(
        () => ng.getComponent(document.querySelector('app-new-grid')).axisSnapGuides.length
      )
    );
  }
  await page.mouse.up();
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  const after = await joints();
  return {
    guides,
    landed: after[referenceId][axis],
    target: target[axis],
    off: Math.abs(after[referenceId][axis] - target[axis]),
  };
};

/** Turn a snapping option on or off through the panel, the way a reader would. */
const setOption = async (control, on) => {
  await page.locator('.topStrip .iconButton').first().click();
  await page.waitForTimeout(400);
  await page.locator('.menuItem', { hasText: 'Settings' }).click();
  await page.waitForTimeout(800);
  const listed = /Snap to Alignment/.test(await page.locator('app-settings-panel').innerText());
  await inAngular(
    page,
    ([control, on]) => {
      const panel = ng.getComponent(document.querySelector('app-settings-panel'));
      panel.settingsForm.controls[control].setValue(on);
    },
    [control, on]
  );
  await page.waitForTimeout(400);
  await page.locator('.closeDrawer').click({ force: true });
  await page.waitForTimeout(400);
  return listed;
};

// --- a bar dragged by its body ----------------------------------------------
await load(payloads['4-Bar']);
record('the settings panel offers it', await setOption('snapToAlignment', true));
const bar = await dragBodyToward('#linkHolder path:not([data-com-mark] *)', 'A', 'D', 'y');
record('dragging a bar by its body draws no guide', bar.guides === 0, bar);
record('and leaves it where the cursor let go, not level with a neighbor', bar.off > 1e-6, bar);
// The drag is aimed three units short of level, so a body that has not been
// pulled anywhere is three units short of level. Anything else -- a nudge onto
// a grid corner included -- moves it off that. The tolerance is a fiftieth of a
// unit: the drag arrives in whole screen pixels, which is worth a few
// hundred-thousandths, while the two snaps this rules out are worth half a grid
// square and the whole three units respectively.
record('and not onto a grid corner either', Math.abs(bar.off - 3) < 0.02, bar);

// --- a ram dragged by its body ----------------------------------------------
await load(payloads['Cylinder_Boom']);
const ram = await dragBodyToward('.cylinder-barrel', 'G', 'O', 'y');
record('dragging a ram by its body is free the same way', ram.guides === 0, ram);
record('and lands where it was let go', Math.abs(ram.off - 3) < 0.02, ram);

// --- a ram squared against its own far mount --------------------------------
/**
 * Drag one mount of a ram to a whisker off level with the other.
 *
 * This is what puts a ram at 0, 90 or 180, and it is what a bar has always
 * been able to do against its own far joint. The ram's other joints travel
 * with the drag and are rightly ignored; the far mount does not, and was being
 * ignored with them.
 */
const squareTheRam = async ({ holdOption, alreadyLoaded } = {}) => {
  if (!alreadyLoaded) await load(payloads['Cylinder_Boom']);
  const mounts = await page.evaluate(() => {
    const srv = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    const ram = srv.cylinderAt(srv.links.find((link) => srv.cylinderAt(link)));
    return {
      dragged: ram.mountA.id,
      fixed: ram.mountB.id,
      draggedAt: { x: ram.mountA.x, y: ram.mountA.y },
      fixedAt: { x: ram.mountB.x, y: ram.mountB.y },
    };
  });
  const scale = await perUnit();
  const box = await page.locator(`#joint_${mounts.dragged}`).boundingBox();
  const dy = -(mounts.fixedAt.y - 4 - mounts.draggedAt.y) * scale;

  if (holdOption) await page.keyboard.down('Alt');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  let guides = 0;
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + (dy * step) / 12);
    await page.waitForTimeout(35);
    guides = Math.max(
      guides,
      await page.evaluate(
        () => ng.getComponent(document.querySelector('app-new-grid')).axisSnapGuides.length
      )
    );
  }
  await page.mouse.up();
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  const after = await joints();
  const a = after[mounts.dragged];
  const b = after[mounts.fixed];
  return {
    guides,
    outOfLevel: Math.abs(a.y - b.y),
    angle: +Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI).toFixed(3),
  };
};

const squared = await squareTheRam();
record('a ram squares up against its own far mount', squared.guides > 0, squared);
record(
  'and stands at exactly 0, 90 or 180 rather than near it',
  squared.outOfLevel < 1e-4 && [0, 90, 180].some((right) => Math.abs(squared.angle - right) < 1e-3),
  squared
);

const ramLoose = await squareTheRam({ holdOption: true });
record('unless Option is held', ramLoose.guides === 0 && ramLoose.outOfLevel > 1e-4, ramLoose);

// --- creating a link off a joint squares up with neighbors (#404) -----------
const attachLevelFrom = async (jointId, { holdOption, alreadyLoaded } = {}) => {
  if (!alreadyLoaded) await load(payloads['4-Bar']);
  const before = await joints();
  const box = await page.locator(`#joint_${jointId}`).boundingBox();
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.click(startX, startY, { button: 'right' });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('#contextMenu .cm-row')].find(
      (node) => node.querySelector('.cm-row__label')?.textContent?.trim() === 'Link'
    );
    item?.click();
  });
  await page.waitForTimeout(300);

  if (holdOption) await page.keyboard.down('Alt');
  // 160 px right of the joint and 3 px off level — inside the 8 px axis snap.
  const aimX = startX + 160;
  const aimY = startY + 3;
  await page.mouse.move(aimX, aimY, { steps: 10 });
  await page.waitForTimeout(200);
  const during = await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    return {
      guides: grid.axisSnapGuides.length,
      domGuides: document.querySelectorAll('.axisSnapGuide').length,
      previewY: grid.linkPreview?.to.y,
    };
  });
  await page.mouse.click(aimX, aimY);
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    return {
      guidesAfter: grid.axisSnapGuides.length,
      joints: Object.fromEntries(
        grid.mechanismSrv.joints.map((joint) => [joint.id, { x: joint.x, y: joint.y }])
      ),
    };
  });
  const addedId = Object.keys(after.joints).find((id) => !(id in before));
  const added = addedId ? after.joints[addedId] : undefined;
  return {
    ...during,
    guidesAfter: after.guidesAfter,
    outOfLevel: added ? Math.abs(added.y - before[jointId].y) : Infinity,
    previewOutOfLevel:
      during.previewY !== undefined ? Math.abs(during.previewY - before[jointId].y) : Infinity,
  };
};

const created = await attachLevelFrom('B');
record(
  'creating a link off a joint draws alignment guides and snaps level',
  created.guides > 0 &&
    created.domGuides > 0 &&
    created.previewOutOfLevel < 1e-4 &&
    created.outOfLevel < 1e-4 &&
    created.guidesAfter === 0,
  created
);

const createdLoose = await attachLevelFrom('B', { holdOption: true });
record(
  'Option suspends creation alignment guides',
  createdLoose.guides === 0 && createdLoose.domGuides === 0 && createdLoose.guidesAfter === 0,
  createdLoose
);

// --- Option steps a bar end in 15 degrees (#410 review) ----------------------
/**
 * Drag joint B of the four-bar to an arbitrary spot with Option held. B sits on
 * two plain bars, AB and BC, and lands on whichever one's fifteen-degree line
 * was nearer; without Option it lands on neither.
 */
const dragBarEnd = async ({ holdOption }) => {
  await load(payloads['4-Bar']);
  const box = await page.locator('#joint_B').boundingBox();
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  if (holdOption) await page.keyboard.down('Alt');
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 37, startY - 23, { steps: 12 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  const after = await joints();
  const bearing = (from) =>
    (Math.atan2(after.B.y - after[from].y, after.B.x - after[from].x) * 180) / Math.PI;
  const offStep = (degrees) => Math.abs(degrees / 15 - Math.round(degrees / 15)) * 15;
  return {
    fromA: bearing('A'),
    fromC: bearing('C'),
    off: Math.min(offStep(bearing('A')), offStep(bearing('C'))),
  };
};

const stepped = await dragBarEnd({ holdOption: true });
record(
  'Option-dragging a bar end lands it on a 15° bearing from its other end',
  stepped.off < 1e-3,
  stepped
);
const unstepped = await dragBarEnd({ holdOption: false });
record('and without Option it lands where it was let go', unstepped.off > 1e-3, unstepped);

// --- forces square up and step in 15 degrees (#410 review) -----------------
const forceState = () =>
  page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const ghost = grid.forceGhost;
    const held = ghost ?? grid.mechanismSrv.forces.at(-1);
    const pillRect = document.querySelector('.creationPill')?.getBoundingClientRect();
    const labelRect = document
      .querySelector('#forceTagHolder .forceLabel')
      ?.getBoundingClientRect();
    const pillClearsName =
      !pillRect ||
      !labelRect ||
      pillRect.right <= labelRect.left ||
      pillRect.left >= labelRect.right ||
      pillRect.bottom <= labelRect.top ||
      pillRect.top >= labelRect.bottom;
    return {
      count: grid.mechanismSrv.forces.length,
      degrees: held ? (held.angleRad * 180) / Math.PI : undefined,
      guides: grid.axisSnapGuides.length,
      domGuides: document.querySelectorAll('.axisSnapGuide').length,
      pill: document.querySelector('.creationPill')?.textContent?.trim() ?? null,
      pillClearsName,
    };
  });
const offStep = (degrees, step) => {
  const turns = degrees / step;
  return Math.abs(turns - Math.round(turns)) * step;
};

/** Right-click the middle of four-bar link BC, choose Force, and aim it nearly level. */
const aimNewForce = async ({ holdOption }) => {
  await load(payloads['4-Bar']);
  const b = await page.locator('#joint_B').boundingBox();
  const c = await page.locator('#joint_C').boundingBox();
  const x = (b.x + b.width / 2 + c.x + c.width / 2) / 2;
  const y = (b.y + b.height / 2 + c.y + c.height / 2) / 2;
  await page.mouse.move(x, y);
  await page.mouse.click(x, y, { button: 'right' });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('#contextMenu .cm-row')].find(
      (node) => node.querySelector('.cm-row__label')?.textContent?.trim() === 'Force'
    );
    item?.click();
  });
  await page.waitForTimeout(300);
  if (holdOption) await page.keyboard.down('Alt');
  // 150 px right and 4 px off level: inside the axis tolerance, 1.5 degrees off.
  await page.mouse.move(x + 150, y - 4, { steps: 10 });
  await page.waitForTimeout(200);
  const during = await forceState();
  await page.screenshot({
    path: `artifacts/snap-alignment-force-new${holdOption ? '-option' : ''}.png`,
  });
  await page.mouse.click(x + 150, y - 4);
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  return { during, after: await forceState() };
};

const newForce = await aimNewForce({ holdOption: false });
record(
  'a new force aimed nearly level squares to 0°, with a guide and its angle in a pill',
  newForce.during.guides === 1 &&
    newForce.during.domGuides === 1 &&
    Math.abs(newForce.during.degrees) < 1e-6 &&
    /^0(\.0+)? ?(°|deg)$/.test(newForce.during.pill ?? '') &&
    newForce.after.count === 1 &&
    Math.abs(newForce.after.degrees) < 1e-6 &&
    newForce.after.guides === 0 &&
    newForce.after.pill === null,
  newForce
);

/** Option on the same aim, 25 degrees up: the arrow steps to 30 rather than squaring. */
const aimNewForceAt = async (degrees, { holdOption }) => {
  await load(payloads['4-Bar']);
  const b = await page.locator('#joint_B').boundingBox();
  const c = await page.locator('#joint_C').boundingBox();
  const x = (b.x + b.width / 2 + c.x + c.width / 2) / 2;
  const y = (b.y + b.height / 2 + c.y + c.height / 2) / 2;
  await page.mouse.move(x, y);
  await page.mouse.click(x, y, { button: 'right' });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    [...document.querySelectorAll('#contextMenu .cm-row')]
      .find((node) => node.querySelector('.cm-row__label')?.textContent?.trim() === 'Force')
      ?.click();
  });
  await page.waitForTimeout(300);
  if (holdOption) await page.keyboard.down('Alt');
  const r = 150;
  const to = [
    x + r * Math.cos((degrees * Math.PI) / 180),
    y - r * Math.sin((degrees * Math.PI) / 180),
  ];
  await page.mouse.move(to[0], to[1], { steps: 10 });
  await page.waitForTimeout(200);
  const during = await forceState();
  await page.mouse.click(to[0], to[1]);
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  return { during, after: await forceState() };
};
const steppedForce = await aimNewForceAt(25, { holdOption: true });
record(
  'Option steps a new force in 15°, with no guide',
  steppedForce.during.guides === 0 &&
    Math.abs(steppedForce.during.degrees - 30) < 1e-6 &&
    Math.abs(steppedForce.after.degrees - 30) < 1e-6,
  steppedForce
);
const freeForce = await aimNewForceAt(25, { holdOption: false });
record(
  'and without Option a slanted force lands where it was aimed',
  freeForce.after.count === 1 && offStep(freeForce.after.degrees, 15) > 0.5,
  freeForce
);

/** Drag the selected crane load's arrowhead to `degrees` from its anchor. */
const dragForceHead = async (degrees, { holdOption }) => {
  await load(payloads['Derrick_Crane']);
  await inAngular(page, () => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    grid.activeObjService.updateSelectedObj(grid.mechanismSrv.forces[0]);
  });
  // A real input after the poke, so the page draws the handles (see e2e/README).
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  const handle = await page.locator('#endForceEndpoint rect.forceEndpointHandle').boundingBox();
  const anchor = await page.locator('circle.forceDisc').boundingBox();
  const ax = anchor.x + anchor.width / 2;
  const ay = anchor.y + anchor.height / 2;
  const r = 140;
  const to = [
    ax + r * Math.cos((degrees * Math.PI) / 180),
    ay - r * Math.sin((degrees * Math.PI) / 180),
  ];
  if (holdOption) await page.keyboard.down('Alt');
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 14 });
  await page.waitForTimeout(200);
  const during = await forceState();
  await page.screenshot({
    path: `artifacts/snap-alignment-force-drag-${degrees}${holdOption ? '-option' : ''}.png`,
  });
  await page.mouse.up();
  if (holdOption) await page.keyboard.up('Alt');
  await page.waitForTimeout(400);
  return { during, after: await forceState() };
};

const plumbDrag = await dragForceHead(-91.2, { holdOption: false });
record(
  "dragging a force's arrowhead nearly plumb squares it to -90°, guide and angle pill on",
  plumbDrag.during.guides === 1 &&
    plumbDrag.during.pill !== null &&
    plumbDrag.during.pillClearsName &&
    Math.abs(Math.abs(plumbDrag.after.degrees) - 90) < 1e-6 &&
    plumbDrag.after.guides === 0 &&
    plumbDrag.after.pill === null,
  plumbDrag
);
const levelDrag = await dragForceHead(1.2, { holdOption: false });
record(
  'and dragging it level keeps the angle pill clear of the force name',
  levelDrag.during.guides === 1 &&
    levelDrag.during.pill !== null &&
    levelDrag.during.pillClearsName &&
    Math.abs(levelDrag.after.degrees) < 1e-6,
  levelDrag
);
const stepDrag = await dragForceHead(-52, { holdOption: true });
record(
  "Option-dragging a force's arrowhead steps it in 15°",
  stepDrag.during.guides === 0 &&
    stepDrag.during.pillClearsName &&
    offStep(stepDrag.after.degrees, 15) < 1e-6,
  stepDrag
);
const looseDrag = await dragForceHead(-52, { holdOption: false });
record(
  'and without Option it lands where it was let go',
  offStep(looseDrag.after.degrees, 15) > 0.5,
  looseDrag
);

// --- turned off entirely -----------------------------------------------------
await load(payloads['Cylinder_Boom']);
await setOption('snapToAlignment', false);
const off = await squareTheRam({ alreadyLoaded: true });
record('and the toggle turns it off entirely', off.guides === 0 && off.outOfLevel > 1e-4, off);
await load(payloads['4-Bar']);
const createdOff = await attachLevelFrom('B', { alreadyLoaded: true });
record(
  'and turns off creation alignment guides too',
  createdOff.guides === 0 && createdOff.outOfLevel > 1e-4,
  createdOff
);
record(
  'which is remembered on this machine',
  (await page.evaluate(() => localStorage.getItem('snapToAlignment'))) === 'false'
);

record('nothing threw', errors.length === 0, errors.slice(0, 3));
await browser.close();

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
