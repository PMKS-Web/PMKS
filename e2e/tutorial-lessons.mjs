import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { waitForReady } from './app-ready.mjs';
import { filmstrip } from './filmstrip.mjs';
import { TEMPLATE_LINKAGES } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';

const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const base = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const captureSteps = process.env.PMKS_CAPTURE_TUTORIAL_STEPS;
const out = captureSteps ? 'artifacts/tutorial-step-capture' : 'artifacts/tutorial-lessons';
const browser = await chromium.launch();
const checks = [];
const errors = [];
const check = (name, result) => {
  checks.push({ name, passed: Boolean(result) });
  console.log(`${result ? 'PASS' : 'FAIL'}  ${name}`);
  assert.ok(result, name);
};

function watch(page) {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // The capture can run before the new step illustrations are checked in.
    if (captureSteps && message.location().url.includes('/assets/tutorial/steps/')) return;
    if (message.type() === 'error' && !/ERR_|favicon|fonts\./.test(message.text())) {
      errors.push(`${message.text()} ${message.location().url}`);
    }
  });
}

async function openCatalog(page) {
  await page.getByRole('button', { name: 'Project menu', exact: true }).click();
  await page.locator('#tutorialButton').click();
}

async function jointCenter(page, id) {
  const box = await page.locator(`#joint_${id}`).boundingBox();
  assert.ok(box, `Joint ${id} is visible`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const nextStep = (guided) =>
  guided.locator('.cardActions').getByRole('button', { name: 'Next Step', exact: true });
async function completeAssist(guided) {
  await guided.locator('.doItButton button').click();
  await guided.locator('.tutorialCard.assisting').waitFor({ state: 'hidden' });
}

const summary = (guided) => guided.getByRole('button', { name: 'Summary', exact: true });
const task = (guided, kind) => guided.locator(`[data-task-kind="${kind}"]`);
const taskCheck = (guided, kind) => task(guided, kind).getByRole('checkbox');

async function crossheadGuidance(page, step) {
  if (step === 2) {
    const tip = await jointCenter(page, 'B');
    await page.mouse.click(tip.x, tip.y, { button: 'right' });
    const wrongCylinder = page
      .locator('#contextMenu .cm-row')
      .filter({ has: page.locator('.cm-row__label', { hasText: /^Cylinder$/ }) });
    await wrongCylinder.waitFor();
    check(
      'the press-head tip cannot take the cylinder in the attach-to-link step',
      (await wrongCylinder.getAttribute('aria-disabled')) === 'true' &&
        !(await wrongCylinder.evaluate((row) => row.classList.contains('cm-tutorial-next')))
    );
    const rowBox = await wrongCylinder.boundingBox();
    await page.mouse.click(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2);
    await page.keyboard.press('Escape');
    await page.mouse.click(tip.x - 215, tip.y);
    check(
      'choosing the blocked cylinder row leaves the original two joints',
      (await page.locator('[id^="joint_"]').count()) === 2
    );
  }

  if (step === 6) {
    check(
      'the press highlights both remaining grounding joints',
      (await page.locator('.tutorialRing').count()) === 2
    );
    const center = await jointCenter(page, 'A');
    await page.mouse.click(center.x, center.y);
    const grounded = page
      .locator('app-edit-panel toggle-block')
      .filter({ hasText: 'Grounded' })
      .getByRole('switch');
    check(
      'grounding the moving press head is blocked in the Edit panel',
      await grounded.evaluate(
        (control) =>
          control.disabled ||
          control.getAttribute('aria-disabled') === 'true' ||
          !!control.closest('[inert]')
      )
    );
    const groundBox = await grounded.boundingBox();
    await page.mouse.click(groundBox.x + groundBox.width / 2, groundBox.y + groundBox.height / 2);
    check(
      'clicking the blocked Grounded switch leaves the press head free',
      await page.evaluate(() => {
        const grid = ng.getComponent(document.querySelector('app-new-grid'));
        return !grid.mechanismSrv.joints.find(({ id }) => id === 'A').ground;
      })
    );
    const supportId = await page.evaluate(() => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return grid.mechanismSrv.sealedStructures()[0].mountA.id;
    });
    const support = await jointCenter(page, supportId);
    await page.mouse.click(support.x, support.y);
    check(
      'the Edit panel highlights Grounded on the intended support',
      await grounded.evaluate((control) => !!control.closest('.tutorial-next'))
    );
    await grounded.click();
    check(
      'grounding one press joint leaves only the other joint highlighted',
      (await page.locator('.tutorialRing').count()) === 1 &&
        (await page.locator(`.tutorialRing[data-tutorial-joint="${supportId}"]`).count()) === 0
    );
  }
}

function nearDrawing(actual, expected) {
  return (
    actual.length === expected.length &&
    actual.every(
      ([id, x, y], index) =>
        id === expected[index][0] &&
        Math.abs(x - expected[index][1]) < 0.02 &&
        Math.abs(y - expected[index][2]) < 0.02
    )
  );
}

function cylinderInputSpeed(page) {
  return page.evaluate(() => {
    const { mechanismSrv } = ng.getComponent(document.querySelector('app-new-grid'));
    const [cylinder] = mechanismSrv.sealedStructures();
    return cylinder ? mechanismSrv.driveSpeedOf(cylinder.seal) : undefined;
  });
}

async function reviewBuild(guided, drawing, title, line, film) {
  const completed = await drawing();
  const first = guided.getByRole('button', { name: 'Step 1', exact: true });
  if (film) await film.during(55, 7, 'review-step-one', () => first.click());
  else await first.click();
  const tasks = guided.locator('.stepChecklist input[type="checkbox"]');
  check(
    title + ' keeps the completed linkage and checklist on step one',
    nearDrawing(await drawing(), completed) &&
      (await tasks.count()) > 0 &&
      (await tasks.evaluateAll((inputs) => inputs.every((input) => input.checked))) &&
      !(await guided.locator('.doItButton').isVisible()) &&
      (await summary(guided).isEnabled())
  );
  await summary(guided).click();
  check(
    title + ' keeps the same linkage and summary after review',
    nearDrawing(await drawing(), completed) &&
      (await guided.locator('.doneLine').innerText()) === line
  );
}

async function captureBuild(context, guided, id) {
  const query = await guided.evaluate((node) =>
    ng.getComponent(node).tutorial.history.urlGenerationService.generateUrlQuery()
  );
  const picture = await context.newPage();
  await picture.setViewportSize({ width: 960, height: 720 });
  try {
    await picture.goto(`${base}/?${query}`, { waitUntil: 'domcontentloaded' });
    await waitForReady(picture);
    await picture.addStyleTag({
      content:
        '.gridLineMinor, .gridLineMajor, #axes, #axes_numbers, app-top-bar, app-bottombar,' +
        ' app-left-tabs, app-right-panel, app-playback-bar, app-view-controls { display: none !important }',
    });
    await picture.evaluate(() =>
      ng.getComponent(document.querySelector('app-new-grid')).svgGrid.scaleToFitLinkage()
    );
    await picture.mouse.move(4, 4);
    await picture.waitForTimeout(500);
    await picture.screenshot({ path: `${out}/${id}.png` });
    await writeFile(`${out}/${id}.url.txt`, `${base}/?${query}\n`);
  } finally {
    await picture.close();
  }
}

// Render exactly the drawing the tutorial assistance made at each step.
async function captureStepExamples(context, examples) {
  const folder = out + '/steps';
  await mkdir(folder, { recursive: true });
  await writeFile(
    out + '/step-examples.json',
    JSON.stringify(Object.fromEntries(examples), null, 2)
  );
  const picture = await context.newPage();
  await picture.setViewportSize({ width: 600, height: 300 });
  const drawingOnly =
    '.gridLineMinor, #axes, #axes_numbers, app-top-bar, app-bottombar, app-notification-stack,' +
    'app-left-tabs, app-right-panel, app-playback-bar, app-view-controls { display: none !important }';
  try {
    for (const [name, query] of examples) {
      await picture.goto(`${base}/?${query}`, { waitUntil: 'domcontentloaded' });
      await waitForReady(picture);
      await picture.addStyleTag({ content: drawingOnly });
      await picture.evaluate(() =>
        ng.getComponent(document.querySelector('app-new-grid')).svgGrid.scaleToFitLinkage(false)
      );
      await waitForReady(picture);
      await picture.screenshot({
        path: `${folder}/${name}.png`,
        animations: 'disabled',
      });
    }
  } finally {
    await picture.close();
  }
}

function illustrationIsAboveSteps(image) {
  const text = image.nextElementSibling;
  if (!text?.classList.contains('stepChecklist')) return false;
  const box = image.getBoundingClientRect();
  const description = text.getBoundingClientRect();
  return box.bottom <= description.top;
}

async function checkCrankTurn(page, build) {
  const turn = await page.evaluate(() => {
    const model = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    const drive = model.joints.find(({ id }) => id === 'A');
    const frames = model.mechanismContaining(drive).joints;
    const angles = frames.map((frame) => {
      const a = frame.find(({ id }) => id === 'A');
      const b = frame.find(({ id }) => id === 'B');
      return Math.atan2(b.y - a.y, b.x - a.x);
    });
    return angles.slice(1).reduce((total, angle, index) => {
      const delta = angle - angles[index];
      return total + Math.atan2(Math.sin(delta), Math.cos(delta));
    }, 0);
  });
  const degrees = Math.abs((turn * 180) / Math.PI);
  check(
    `the assisted ${build} crank turns a full 360 degrees (measured ${degrees.toFixed(1)})`,
    Math.abs(degrees - 360) <= 3
  );
}

async function playSaw(page) {
  const motion = await page.evaluate(() => {
    const model = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
    const pivot = model.joints.find(({ id }) => id === 'C');
    const blade = model.joints.find(({ id }) => id === 'E');
    const frames = model.mechanismContaining(blade).joints;
    const samples = frames.map((frame) => frame.find(({ id }) => id === 'E'));
    const range = (axis) =>
      Math.max(...samples.map((joint) => joint[axis])) -
      Math.min(...samples.map((joint) => joint[axis]));
    return { x: range('x'), y: range('y'), bladeSlope: Math.abs(blade.y - pivot.y) };
  });
  check(
    'the saw blade stays horizontal and slides through a full cycle',
    motion.x > 0.4 && motion.y < 1e-6 && motion.bladeSlope < 1e-6
  );
  await checkCrankTurn(page, 'saw');
  const blade = page.locator('#joint_E').first();
  const before = await blade.boundingBox();
  const film = filmstrip(page, out + '/saw-playback');
  await film.during(65, 12, 'play', async () => {
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.waitForFunction(
      (x) => Math.abs(document.querySelector('#joint_E').getBoundingClientRect().x - x) > 15,
      before.x
    );
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
  });
}

try {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await startQuiet(desktop);
  const page = await desktop.newPage();
  watch(page);
  const film = filmstrip(page, out);
  const panel = page.locator('app-tutorial-lessons');
  const guided = page.locator('app-tutorial-panel');
  const choose = (title) =>
    panel.getByRole('button', { name: new RegExp(`^${title}`, 'i') }).click();
  const clear = page.getByRole('button', { name: 'Clear and Start', exact: true });
  const stepExamples = new Map();
  const drawing = () =>
    page.evaluate(() => {
      const grid = ng.getComponent(document.querySelector('app-new-grid'));
      return grid.mechanismSrv.joints
        .map(({ id, x, y }) => [id, x, y])
        .sort(([a], [b]) => a.localeCompare(b));
    });

  await page.goto(`${base}?${TEMPLATE_LINKAGES.Four_Bar}`, { waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  const before = await drawing();
  assert.ok(before.length > 0);
  await film.during(35, 10, 'open', () => openCatalog(page));
  check(
    'opening Tutorials keeps the drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  check(
    'the catalog shows six builds and their estimated durations',
    (await panel.locator('.buildChoice').count()) === 6 &&
      (await panel.getByText(/About \d+ min/).count()) === 6 &&
      (await panel.getByText('Start Here').count()) === 1
  );
  check(
    'the heading receives focus',
    await panel
      .getByRole('heading', { name: 'Guided Builds' })
      .evaluate((node) => node === document.activeElement)
  );
  await page.screenshot({ path: `${out}/catalog-desktop.png` });
  if (!captureSteps) {
    const cards = panel.locator('.buildChoice');
    const previews = cards.locator('img.animated');
    check(
      'all six cards use mechanism names and have animated previews',
      (await previews.count()) === 6 &&
        (await cards.locator('.title').allTextContents()).every(
          (label) => !label.startsWith('Build ')
        )
    );
    const first = cards.first().getByRole('button');
    const preview = previews.first();
    await preview.evaluate((image) => image.decode());
    const hover = filmstrip(page, out + '/catalog-hover', await panel.boundingBox());
    const opacity = () => preview.evaluate((image) => getComputedStyle(image).opacity);
    const surface = () =>
      first.evaluate((button) => {
        const style = getComputedStyle(button);
        return { color: style.backgroundColor, shadow: style.boxShadow };
      });
    const rest = await surface();
    check('the card uses the still at rest', (await opacity()) === '0');
    await hover.shot('idle');
    await hover.during(55, 10, 'hover', () => first.hover());
    check(
      'hover lifts the card and reveals the loop without changing the card surface',
      (await opacity()) === '1' &&
        (await surface()).color === rest.color &&
        (await surface()).shadow !== rest.shadow
    );
    await hover.during(55, 9, 'leave', () => page.mouse.move(15, 500));
    check('leaving the card brings back the still', (await opacity()) === '0');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await first.hover();
    check('reduced motion keeps the still on hover', !(await preview.isVisible()));
    await page.emulateMedia({ reducedMotion: null });
    await page.mouse.move(15, 500);
  }

  await choose('Four-Bar');
  await clear.waitFor();
  await page.screenshot({ path: `${out}/clear-dialog.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await clear.waitFor({ state: 'hidden' });
  check(
    'Cancel leaves the catalog and the drawing in place',
    (await panel.isVisible()) && JSON.stringify(await drawing()) === JSON.stringify(before)
  );
  await choose('Four-Bar');
  await clear.click();
  await guided.waitFor();
  check(
    'four-bar starts on the empty grid with five steps',
    (await drawing()).length === 0 &&
      (await guided.locator('.stepBar:not(.summaryBar)').count()) === 5
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await guided.waitFor({ state: 'hidden' });
  check(
    'Undo restores the pre-tutorial drawing',
    JSON.stringify(await drawing()) === JSON.stringify(before)
  );

  // The returning reader chooses the same four-bar from the catalog.
  await openCatalog(page);
  await choose('Four-Bar');
  await clear.click();
  await guided.waitFor();

  for (const [id, title, stepIcons] of [
    ['four-bar', 'Four-Bar', ['new_link', 'new_link', 'add_ground', 'add_input', null]],
    [
      'crosshead',
      'Small Press',
      [
        'new_link',
        'add_cylinder',
        'joint_welded',
        'new_link',
        'joint_welded',
        'add_ground',
        'add_input',
      ],
    ],
    [
      'slider',
      'Sliding Link',
      ['new_link', 'new_link', 'joint_pin_in_slot', 'add_ground', 'add_input'],
    ],
    ['cylinder', 'Cylinder-Powered Link', ['new_link', 'add_cylinder', 'add_ground', 'add_input']],
    [
      'slot',
      'Link with a Slot',
      ['new_link', 'new_link', 'joint_pin_in_slot', 'add_ground', 'add_input'],
    ],
    [
      'saw',
      'Reciprocating Saw',
      [
        'new_link',
        'new_link',
        'joint_pin_in_slot',
        'new_link',
        'joint_prismatic',
        'add_ground',
        'add_input',
      ],
    ],
  ]) {
    if (id !== 'four-bar') {
      await choose(title);
      await clear.click();
      await guided.waitFor();
    }
    check(title + ' begins on a bare grid', (await drawing()).length === 0);
    const count = await guided.locator('.stepBar:not(.summaryBar)').count();
    assert.equal(count, stepIcons.length, `${title} step count`);
    check(
      title + ' keeps Summary disabled before the build is complete',
      await summary(guided).isDisabled()
    );
    for (let n = 1; n <= count; n++) {
      assert.equal(await guided.locator('.stepBar.here').getAttribute('aria-label'), 'Step ' + n);
      if (id === 'crosshead' && n === 3 && !captureSteps) {
        const currentDrawing = await drawing();
        await guided.getByRole('button', { name: 'Previous Step', exact: true }).click();
        check(
          'reviewing the cylinder attachment keeps the cylinder on the grid',
          nearDrawing(await drawing(), currentDrawing) &&
            !(await guided.locator('.doItButton').isVisible())
        );
        await nextStep(guided).click();
        check(
          'moving forward after review opens the active weld step',
          nearDrawing(await drawing(), currentDrawing) &&
            (await guided.locator('.doItButton').isVisible()) &&
            (await guided.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 3'
        );
      }
      const illustration = guided.locator('.stepIllustration');
      assert.equal(await illustration.count(), 1);
      if (!captureSteps) {
        await illustration.evaluate((img) => img.decode());
        assert.ok(
          await illustration.evaluate(illustrationIsAboveSteps),
          'the example illustration sits above the checklist'
        );
      }
      const expectedIcon = stepIcons[n - 1];
      if (expectedIcon) {
        const dragToSlot = (id === 'slot' || id === 'saw') && n === 3;
        if (!dragToSlot) {
          const inline = guided.locator(
            `.stepChecklist li > span > mat-icon[data-mat-icon-name="${expectedIcon}"]`
          );
          const routes = id === 'crosshead' && n === 2 ? 1 : 2;
          assert.ok(
            (await inline.count()) >= routes,
            `${title} step ${n} shows an inline icon for each route`
          );
          await inline.first().locator('svg').waitFor();
          assert.ok(
            await inline
              .first()
              .evaluate(
                (el) =>
                  el.nextElementSibling?.matches('.cdk-visually-hidden') &&
                  el.nextElementSibling.textContent?.trim()
              ),
            `${title} step ${n} includes a screen reader label for the icon`
          );
        }
        if (id === 'crosshead' && n === 3) {
          await guided.screenshot({ path: out + '/weld-hint.png' });
        }
      }
      if (captureSteps === '1' || captureSteps === id) {
        await completeAssist(guided);
        if (n < count) await nextStep(guided).click();
        else await nextStep(guided).waitFor();
        if (id !== 'four-bar' || n !== 5) {
          const query = await guided.evaluate((node) =>
            ng.getComponent(node).tutorial.history.urlGenerationService.generateUrlQuery()
          );
          stepExamples.set(`${id}-${n}`, query);
        }
        continue;
      }
      if (id === 'slider' && n === 2) {
        check(
          'the attach-link step shows the menu and Edit routes',
          (await guided.locator('.stepChecklist .instructionLines li').count()) === 2
        );
        await guided.screenshot({ path: out + '/attach-link-control.png' });
      }
      if ((id === 'crosshead' || id === 'cylinder') && n === 2) {
        const placementHint = guided.locator('.stepHint');
        check(
          'the cylinder hint has a bold label and separate barrel and rod bullets',
          (await placementHint.locator('strong').innerText()) === 'Hint' &&
            (
              await placementHint.locator('ul > li:not(:has(mat-icon)) > span').allTextContents()
            ).join('|') ===
              'Adding a cylinder on the grid places the barrel where you start.|Attaching a cylinder to a joint or link connects the rod there.'
        );
        await guided.screenshot({ path: out + '/cylinder-placement-hint.png' });
      }
      if (id === 'crosshead') await crossheadGuidance(page, n);
      if (id === 'crosshead' && n === 2) {
        check(
          'press instructions attach a cylinder directly to the bar without a joint ring',
          /middle of Link AB from the left side/.test(
            await guided.locator('.stepText').innerText()
          ) && (await page.locator('.tutorialRing').count()) === 0
        );
        const a = await jointCenter(page, 'A');
        const b = await jointCenter(page, 'B');
        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2;
        await film.during(75, 7, 'attach-to-press-bar', async () => {
          await page.mouse.click(x, y, { button: 'right' });
          check(
            'the cylinder command is highlighted on the intended press link',
            await page
              .locator('#contextMenu .cm-tutorial-next')
              .getByText('Cylinder', { exact: true })
              .isVisible()
          );
          await page.locator('#contextMenu').getByText('Cylinder', { exact: true }).click();
          await page.mouse.move(x - 220, y, { steps: 8 });
          await page.mouse.click(x - 220, y);
        });
        await nextStep(guided).click();
        check(
          'attaching directly creates the cylinder joint between the two existing joints',
          await page.evaluate(() => {
            const mechanism = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
            const [cylinder] = mechanism.sealedStructures();
            const bar = mechanism.links.find(({ joints }) =>
              ['A', 'B'].every((id) => joints.some((joint) => joint.id === id))
            );
            return bar.joints.length === 3 && bar.joints.includes(cylinder.mountB);
          })
        );
        continue;
      }
      if (id === 'slider' && n === 2 && !captureSteps) {
        const beforeDrag = await drawing();
        const firstJoint = await jointCenter(page, 'B');
        await page.mouse.click(firstJoint.x + 55, firstJoint.y - 75);
        await filmstrip(page, out + '/guided-joint-drag').during(60, 8, 'move-joint', async () => {
          await page.mouse.move(firstJoint.x, firstJoint.y);
          await page.mouse.down();
          await page.mouse.move(firstJoint.x + 42, firstJoint.y - 25, { steps: 8 });
          await page.mouse.up();
        });
        check(
          'a joint can be moved after clicking empty grid in a guided build',
          !nearDrawing(await drawing(), beforeDrag)
        );
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        const joint = await jointCenter(page, 'B');
        await page.mouse.click(joint.x, joint.y);
        const attach = page
          .locator('app-edit-panel .compactAttachStrip')
          .getByRole('button', { name: 'Link', exact: true });
        check(
          'Edit allows attaching the expected link but not a cylinder',
          (await attach.isEnabled()) &&
            (await page
              .locator('app-edit-panel .compactAttachStrip')
              .getByRole('button', { name: 'Cylinder', exact: true })
              .isDisabled())
        );
        await attach.click();
        await page.mouse.move(joint.x + 120, joint.y + 45);
        await page.mouse.click(joint.x + 120, joint.y + 45);
        check(
          'attaching from Edit completes the guided link step',
          (await drawing()).length === 3 && (await nextStep(guided).isEnabled())
        );
        await nextStep(guided).click();
        continue;
      }
      if (id === 'four-bar' && n === 3 && !captureSteps) {
        const a = await jointCenter(page, 'A');
        const b = await jointCenter(page, 'B');
        const d = await jointCenter(page, 'D');
        const group = page.locator('app-multi-edit-panel');
        const ground = group.getByRole('switch', { name: 'Grounded', exact: true });
        async function selectPair(second) {
          await page.mouse.click(a.x, a.y);
          const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
          await page.keyboard.down(modifier);
          await page.mouse.click(second.x, second.y);
          await page.keyboard.up(modifier);
        }
        await selectPair(b);
        check(
          'the normal selection panel disables Grounded for the wrong pair',
          await ground.isDisabled()
        );
        await filmstrip(page, out + '/group-grounding').during(55, 7, 'select-supports', () =>
          selectPair(d)
        );
        check(
          'the normal selection panel highlights Grounded for the two supports',
          (await ground.isEnabled()) &&
            (await group.locator('.guidedGround').count()) === 1 &&
            (await group.getByRole('button', { name: 'Lock', exact: true }).isDisabled()) &&
            /2\s+Joints/i.test(await group.locator('editable-title-block').innerText()) &&
            (await group.getByText('Geometry', { exact: true }).isVisible())
        );
        await ground.click();
        check(
          'the standard Grounded switch grounds both supports',
          await nextStep(guided).isEnabled()
        );
        await nextStep(guided).click();
        continue;
      }
      if (id === 'slider' && n === 4) {
        const pin = await jointCenter(page, 'C');
        await page.mouse.click(pin.x, pin.y);
        const notice = page
          .locator('app-edit-panel .panelNotice')
          .filter({ hasText: 'Nowhere to slide' });
        check(
          'the guided pin-in-slot message uses muted text without an error or bold lead',
          await notice.evaluate(
            (node) =>
              node.classList.contains('panelNotice--info') &&
              !node.querySelector('.panelNotice__lead') &&
              getComputedStyle(node).color ===
                getComputedStyle(node.querySelector('.panelNotice__icon')).color
          )
        );
        check(
          'the slot is set before either end is grounded',
          await page.evaluate(() => {
            const model = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
            const slot = model.joints.find(({ id }) => id === 'C');
            return slot.rotates && model.joints.every(({ ground }) => !ground);
          })
        );
      }
      if (id === 'saw' && n === 5) {
        const guideJoint = await jointCenter(page, 'C');
        await page.mouse.click(guideJoint.x, guideJoint.y);
        const prismatic = page.getByRole('button', { name: 'Prismatic', exact: true });
        const welded = page.getByRole('button', { name: 'Welded', exact: true });
        check(
          'the saw highlights Prismatic and disables Welded on the guide joint',
          (await prismatic.evaluate((choice) => choice.classList.contains('highlighted'))) &&
            (await welded.isDisabled())
        );
        await prismatic.click();
        await nextStep(guided).click();
        continue;
      }
      const finalInput = id !== 'four-bar' && n === count;
      const targetSpeed = { crosshead: 1, cylinder: 1, slot: 15 }[id] ?? 20;
      const inputCard = guided.locator('.stepTitle, .checklistCopy');
      const beforeInput = finalInput ? await inputCard.allTextContents() : undefined;
      if (finalInput) {
        const unit = id === 'crosshead' || id === 'cylinder' ? 'cm/s' : 'RPM';
        check(
          title + ' gives the speed with its unit and Enter instruction',
          (await task(guided, 'speed').innerText()).includes(
            `enter ${targetSpeed} ${unit} for Input Speed, then press Enter`
          )
        );
      }
      if (id === 'saw' && n === count) {
        const input = await jointCenter(page, 'A');
        await page.mouse.click(input.x, input.y);
        await page.getByRole('switch', { name: 'Driven Input', exact: true }).click();
        const speed = page.getByRole('textbox', { name: 'Input Speed', exact: true });
        check(
          'turning on the saw input keeps the card copy and leaves Next Step disabled',
          JSON.stringify(await inputCard.allTextContents()) === JSON.stringify(beforeInput) &&
            (await speed.isVisible()) &&
            (await page.getByRole('switch', { name: 'Driven Input', exact: true }).isChecked()) &&
            (await nextStep(guided).isDisabled())
        );
        await speed.fill('0');
        await speed.press('Enter');
        check('zero does not complete the input step', await nextStep(guided).isDisabled());
        // Exercise a resumed input already set to the normal example value.
        await page.evaluate(() => {
          const { mechanismSrv } = ng.getComponent(document.querySelector('app-new-grid'));
          mechanismSrv.setDriveSpeed(
            mechanismSrv.joints.find((joint) => joint.input),
            20
          );
          mechanismSrv.updateMechanism(true);
        });
        check(
          'the existing 20 leaves the original instructions in place',
          JSON.stringify(await inputCard.allTextContents()) === JSON.stringify(beforeInput)
        );
        await speed.fill('20.0');
        await speed.press('Enter');
        check(
          'explicit re-entry checks off the existing speed without checking off Play',
          (await taskCheck(guided, 'speed').isChecked()) &&
            !(await taskCheck(guided, 'play').isChecked()) &&
            (await nextStep(guided).isDisabled())
        );
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        check('Undo clears the speed checkbox', !(await taskCheck(guided, 'speed').isChecked()));
        const restoredInput = await jointCenter(page, 'A');
        await page.mouse.click(restoredInput.x, restoredInput.y);
        await speed.fill('-20');
        await speed.press('Enter');
        check(
          'reversing direction at the same speed checks off the speed task',
          (await taskCheck(guided, 'speed').isChecked()) &&
            (await page.evaluate(() => {
              const { mechanismSrv } = ng.getComponent(document.querySelector('app-new-grid'));
              return mechanismSrv.driveSpeedOf(mechanismSrv.joints.find((joint) => joint.input));
            })) === -20
        );
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        check('Undo restores the speed prompt', !(await taskCheck(guided, 'speed').isChecked()));
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        check(
          'Redo restores the entered input speed with the same instructions',
          (await taskCheck(guided, 'speed').isChecked()) &&
            JSON.stringify(await inputCard.allTextContents()) === JSON.stringify(beforeInput)
        );
        continue;
      }
      if (id === 'slot' && n === 2) {
        const addLink = page.getByRole('button', { name: 'Add Link', exact: true });
        await addLink.click();
        check(
          'the Edit panel can start a separate link on an occupied grid',
          await page.evaluate(
            () =>
              ng.getComponent(document.querySelector('app-new-grid')).armedCanvasTool() ===
              'addLink'
          )
        );
        await addLink.click();
        check(
          'drawing a separate link does not ring a joint',
          (await page.locator('.tutorialRing').count()) === 0
        );
      }
      if (id === 'crosshead' && n === 3) {
        check(
          'the weld step explains why the parts move together',
          (await guided
            .locator('.stepHint')
            .getByText(/a welded joint holds/i)
            .isVisible()) && (await guided.locator('.stepText').innerText()).includes('Welded')
        );
      }
      if (id === 'crosshead' && n === 6) {
        check(
          'the first support step offers a keyboard multi-select tip',
          await guided.getByText(/fix both joints at once/i).isVisible()
        );
      }
      if (id === 'crosshead' && n === 5) {
        const barrelMountName = await page.evaluate(() => {
          const grid = ng.getComponent(document.querySelector('app-new-grid'));
          return grid.mechanismSrv.sealedStructures()[0].mountA.name;
        });
        check(
          'the second press weld names the actual barrel-mount joint',
          (await guided.locator('.stepText').innerText()) ===
            `Set Joint Type to Welded for Joint ${barrelMountName}.`
        );
      }
      if ((id === 'crosshead' || id === 'cylinder') && n === count) {
        const driveName = await page.evaluate(() => {
          const grid = ng.getComponent(document.querySelector('app-new-grid'));
          return grid.mechanismSrv.sealedStructures()[0].seal.name;
        });
        check(
          title + ' names the cylinder joint that receives the input',
          (await task(guided, 'input').locator('.stepText').innerText()) ===
            `Turn on Driven Input for Joint ${driveName}.`
        );

        if (id === 'cylinder' && !captureSteps) {
          const seal = await jointCenter(page, driveName);
          await page.mouse.click(seal.x, seal.y);
          await page.getByRole('switch', { name: 'Driven Input', exact: true }).click();
          const speed = page.getByRole('textbox', { name: 'Input Speed', exact: true });
          check(
            'the cylinder waits for a linear speed with the original card copy',
            (await page.locator('.inputSettings .input-unit').innerText()).includes('/s') &&
              (await nextStep(guided).isDisabled()) &&
              JSON.stringify(await inputCard.allTextContents()) === JSON.stringify(beforeInput)
          );
          const requested = String(targetSpeed);
          await speed.fill(requested);
          await speed.press('Enter');
          check(
            'the cylinder saves the requested linear speed and keeps the same instructions',
            Math.abs(await cylinderInputSpeed(page)) === Number(requested) &&
              (await taskCheck(guided, 'speed').isChecked()) &&
              JSON.stringify(await inputCard.allTextContents()) === JSON.stringify(beforeInput)
          );
          check(
            'the completed input stays visible while the checklist waits for Play',
            (await page.locator('.inputSettings input').first().isVisible()) &&
              (await nextStep(guided).isDisabled())
          );
          continue;
        }
      }
      await completeAssist(guided);
      if (finalInput) {
        assert.deepEqual(await inputCard.allTextContents(), beforeInput);
        check(
          title + ' applies an example Input Speed with Do This Step For Me',
          targetSpeed ===
            (await page.evaluate(() => {
              const { mechanismSrv } = ng.getComponent(document.querySelector('app-new-grid'));
              return Math.abs(
                mechanismSrv.driveSpeedOf(mechanismSrv.joints.find((joint) => joint.input))
              );
            }))
        );
      }
      if (id === 'four-bar' && n === 1) {
        await nextStep(guided).waitFor();
        // This outlasts the previous 2.6-second auto-advance.
        await page.waitForTimeout(2900);
        check(
          'a completed step stays open until the reader selects Next Step',
          (await guided.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 1' &&
            (await nextStep(guided).isEnabled())
        );
      }
      if (n < count) {
        if (id === 'slider' && n === 1) {
          const frames = filmstrip(page, out + '/illustrated-step');
          await frames.during(65, 8, 'next', () => nextStep(guided).click());
        } else {
          await nextStep(guided).click();
        }
      }
    }
    await nextStep(guided).waitFor();
    const markerCount = await page.locator('app-playback-bar .poiMarker').count();
    check(
      title + ' shows the yellow-dot hint only when its animation bar has markers',
      (await guided
        .locator('.stepHint')
        .getByText(/yellow dot/i)
        .count()) === Number(markerCount > 0),
      String(markerCount)
    );
    const reverse = page.getByRole('button', { name: /^Reverse M1\b/ });
    if (!captureSteps) {
      check(title + ' disables Reverse on the final tutorial step', await reverse.isDisabled());
    }
    if (!captureSteps && (id === 'cylinder' || id === 'saw')) {
      check(
        title + ' waits for Play after manual speed entry',
        (await summary(guided).isDisabled()) && !(await taskCheck(guided, 'play').isChecked())
      );
      await page.getByRole('button', { name: 'Play', exact: true }).click();
    } else {
      check(title + ' assistance checks off Play', await taskCheck(guided, 'play').isChecked());
    }
    await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    await page.locator('.stopButton').click();
    await page.waitForFunction(() =>
      ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.isAtStartPose()
    );
    check(
      title + ' checks off Play and can return to its start on the final tutorial step',
      (await taskCheck(guided, 'play').isChecked()) && (await nextStep(guided).isEnabled())
    );
    await nextStep(guided).click();
    await guided.locator('.doneCard').waitFor();
    if (!captureSteps) {
      check(title + ' restores Reverse on Summary', await reverse.isEnabled());
    }
    check(
      title + ' keeps the final numbered step marked complete on Summary',
      (
        await guided
          .getByRole('button', { name: 'Step ' + count, exact: true })
          .getAttribute('class')
      )
        .split(/\s+/)
        .includes('done')
    );
    check(
      title + ' finishes in the expected mode with a runnable linkage',
      (await page
        .locator(
          id === 'four-bar'
            ? '.tabButton.active[aria-label^="Kinematic Analysis"]'
            : '.tabButton.active[aria-label="Edit"]'
        )
        .isVisible()) &&
        (await page.getByRole('button', { name: 'Play', exact: true }).isEnabled()) &&
        /You built/.test(await guided.locator('.doneLine').innerText())
    );
    check(
      title + ' offers no Start Over action',
      (await guided.getByRole('button', { name: 'Start Over', exact: true }).count()) === 0
    );
    if (['1', id].includes(process.env.PMKS_CAPTURE_TUTORIAL_STILLS)) {
      await captureBuild(desktop, guided, id);
    }
    const cylinderSpeed =
      id === 'cylinder' && !captureSteps ? await cylinderInputSpeed(page) : undefined;
    if (!captureSteps) {
      await reviewBuild(
        guided,
        drawing,
        title,
        await guided.locator('.doneLine').innerText(),
        id === 'four-bar' ? film : undefined
      );
    }
    if (id === 'cylinder' && !captureSteps) {
      check(
        'returning from review preserves the entered cylinder speed',
        cylinderSpeed !== undefined && (await cylinderInputSpeed(page)) === cylinderSpeed
      );
      const completeDrawing = await drawing();
      await guided.getByRole('button', { name: 'Step 1', exact: true }).click();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitForReady(page);
      await guided.getByRole('button', { name: 'Step 1', exact: true }).waitFor();
      check(
        'reloading keeps the step being reviewed, the drawing, and cylinder speed',
        (await guided.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 1' &&
          nearDrawing(await drawing(), completeDrawing) &&
          cylinderSpeed !== undefined &&
          (await cylinderInputSpeed(page)) === cylinderSpeed
      );
      await guided.getByRole('button', { name: 'Step 2', exact: true }).click();
      check(
        'review after reload still shows the completed linkage',
        nearDrawing(await drawing(), completeDrawing) &&
          !(await guided.locator('.doItButton').isVisible())
      );
      await summary(guided).click();
    }
    if (id === 'slot') {
      await checkCrankTurn(page, 'link with a slot');
      const film = filmstrip(page, out + '/slot-playback');
      await film.during(330, 13, 'play', async () => {
        await page.getByRole('button', { name: 'Play', exact: true }).click();
        await page.waitForFunction(() => {
          const model = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
          const drive = model.joints.find(({ id }) => id === 'A');
          const index = model.indexOfMechanismContaining(drive);
          return model.secondsOf(index) > 0.9 * model.mechanisms[index].cyclePeriod;
        });
        await page.getByRole('button', { name: 'Pause', exact: true }).click();
      });
    }
    if (id === 'saw') {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await guided.locator('.doneCard').waitFor({ state: 'hidden' });
      check(
        'undoing the input returns to the last card',
        /Step 7 of 7/.test(await guided.locator('.cardLead').innerText())
      );
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await nextStep(guided).click();
      await guided.locator('.doneCard').waitFor();
      await playSaw(page);
    }
    if (id === 'crosshead' && !captureSteps) {
      const groundedEnd = await page.evaluate(() => {
        const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
        const [cylinder] = m.sealedStructures();
        const end = cylinder.rodRoot.joints.find(
          (joint) => joint !== cylinder.mountB && joint !== cylinder.seal
        );
        m.activeObjService.updateSelectedObj(end);
        m.toggleGround();
        return end.name;
      });
      await page.mouse.move(20, 450);
      await guided
        .locator('.warnHint')
        .filter({ hasText: 'The moving link needs to stay free' })
        .waitFor();
      check(
        'the final Small Press card explains which extra ground must be removed',
        /Step 7 of 7/.test(await guided.locator('.cardLead').innerText()) &&
          (await guided.locator('.warnHint').innerText()).includes(
            'Grounded for Joint ' + groundedEnd
          )
      );
      await page.getByRole('switch', { name: 'Grounded', exact: true }).click();
      await nextStep(guided).click();
      await guided.locator('.doneCard').waitFor();
    }
    if (id === 'crosshead') {
      check(
        'the cylinder has a grounded welded frame and a welded press head',
        await page.evaluate(() => {
          const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
          const [cylinder] = m.sealedStructures();
          return (
            cylinder.seal.input &&
            cylinder.mountA.ground &&
            cylinder.mountA.isWelded &&
            cylinder.mountB.isWelded &&
            m.oneValidMechanismExists()
          );
        })
      );
      await page.screenshot({
        path: out + '/crosshead-complete.png',
        style: 'app-notification-stack { visibility: hidden }',
      });
    }
    await guided.getByRole('button', { name: 'Back to Tutorials', exact: true }).click();
    const completedBuild = panel.getByRole('button', {
      name: new RegExp(`^${title}.*Completed`, 'i'),
    });
    check(title + ' keeps its Completed badge', await completedBuild.isVisible());
    if (id === 'four-bar') {
      await completedBuild.click();
      await clear.click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      check(
        'choosing the completed Four-Bar starts step one on a clear grid',
        (await drawing()).length === 0 &&
          (await guided.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 1'
      );
      await guided.getByRole('button', { name: 'Back to Tutorials', exact: true }).click();
      check(
        'the completed badge survives starting a new run and the catalog has no Restart button',
        (await completedBuild.isVisible()) &&
          (await panel.getByRole('button', { name: 'Restart Tutorial', exact: true }).count()) === 0
      );
      // The next catalog choice expects an existing drawing to confirm clearing.
      await completedBuild.click();
      await completeAssist(guided);
      await guided.getByRole('button', { name: 'Back to Tutorials', exact: true }).click();
    }
  }
  await page.screenshot({ path: out + '/catalog-completed.png' });
  if (stepExamples.size) await captureStepExamples(desktop, stepExamples);

  await panel.getByRole('button', { name: 'Close Tutorials' }).click();
  await openCatalog(page);
  await choose('Sliding Link');
  await clear.click();
  await guided.waitFor();
  const setup = await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const m = grid.mechanismSrv;
    m.addBar({ x: -5, y: -4 }, { x: -4, y: -4 });
    const crank = m.addBar({ x: -2, y: 0 }, { x: -2, y: 1 });
    const coupler = m.addBarFrom(crank.joints[1], { x: 2, y: 0 });
    const [base, tip] = crank.joints;
    const slider = coupler.joints.find((joint) => joint !== tip);
    for (const joint of [base, slider]) {
      m.activeObjService.updateSelectedObj(joint);
      m.toggleGround();
    }
    ng.getComponent(
      document.querySelector('app-tutorial-panel')
    ).tutorial.construction.jointTypes.set(slider, 'prismatic');
    ng.applyChanges(grid);
    return { slider: slider.id };
  });
  await nextStep(guided).click();
  await nextStep(guided).click();
  check(
    'a slider build follows the connected crank even when another bar was drawn first',
    (await guided.locator('.stepTitle').innerText()).includes(`Joint ${setup.slider}`)
  );
  await completeAssist(guided);
  await nextStep(guided).click();
  check(
    'assistance changes a grounded Prismatic joint to Pin-in-slot',
    await page.evaluate((id) => {
      const m = ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv;
      const joint = m.joints.find((part) => part.id === id);
      return joint.rotates && joint.ground && Math.abs(joint.slotAngle) < 0.01;
    }, setup.slider)
  );
  check(
    'the grounding page is still shown even when both joints were already grounded',
    (await guided.locator('.stepBar.here').getAttribute('aria-label')) === 'Step 4'
  );
  await nextStep(guided).click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await guided.waitFor();
  check(
    'a reload resumes the sliding build on the input step',
    /Step 5 of 5/.test(await guided.locator('.cardLead').innerText())
  );

  await openCatalog(page);
  await choose('Cylinder-Powered Link');
  await clear.click();
  await completeAssist(guided);
  await guided.locator('.nextButton').click();
  const freeEnd = await page.evaluate(() => {
    const grid = ng.getComponent(document.querySelector('app-new-grid'));
    const m = grid.mechanismSrv;
    const rockerEnd = m.links[0].joints[1];
    m.createCylinderFrom(
      rockerEnd,
      { x: rockerEnd.x + 4, y: rockerEnd.y - 1.5 },
      undefined,
      rockerEnd
    );
    ng.applyChanges(grid);
    return m.sealedStructures()[0].mountB.id;
  });
  await guided.locator('.nextButton').click();
  await guided.locator('.stepTitle').getByText('Ground Joints', { exact: true }).waitFor();
  check(
    'the cylinder build includes the free rod joint in its shared grounding step',
    (await task(guided, 'ground').count()) === 2 &&
      (await task(guided, 'ground')
        .filter({ hasText: /Joint A/ })
        .count()) === 1 &&
      (await task(guided, 'ground')
        .filter({ hasText: `Joint ${freeEnd}` })
        .count()) === 1
  );

  const firstVisit = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const fresh = await firstVisit.newPage();
  watch(fresh);
  await fresh.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(fresh);
  await openCatalog(fresh);
  check(
    'the first-visit offer is hidden while the catalog is open',
    !(await fresh.getByRole('button', { name: 'Start Tutorial' }).isVisible())
  );
  await fresh.getByRole('button', { name: 'Close Tutorials' }).click();
  await fresh.getByRole('button', { name: 'Start Tutorial' }).click();
  check(
    'Start Tutorial goes directly to the five-step four-bar',
    (await fresh.locator('app-tutorial-panel .stepBar:not(.summaryBar)').count()) === 5
  );

  const firstGuide = fresh.locator('app-tutorial-panel');
  const firstNext = nextStep(firstGuide);
  for (let n = 0; n < 3; n++) {
    await completeAssist(firstGuide);
    await firstNext.click();
  }
  await fresh.locator('.tutorialRing').first().waitFor();
  await openCatalog(fresh);
  await fresh.getByRole('heading', { name: 'Guided Builds' }).waitFor();
  check(
    'the catalog hides the previous step highlight',
    (await fresh.locator('.tutorialRing').count()) === 0
  );
  await fresh.getByRole('button', { name: 'Close Tutorials' }).click();
  await firstGuide.waitFor({ state: 'hidden' });
  check(
    'closing Guided Builds closes the active tutorial and leaves it available to resume',
    await fresh.locator('.resumeCard').isVisible()
  );
  await fresh.locator('.resumeCard').click();
  await fresh.locator('.tutorialRing').first().waitFor();

  await fresh.getByRole('button', { name: 'Project menu', exact: true }).click();
  await fresh.waitForFunction(() => document.querySelectorAll('#templatesButton').length === 1);
  await fresh.getByRole('button', { name: 'Mechanism Library', exact: true }).click();
  await fresh.getByRole('button', { name: 'Close the library', exact: true }).click();
  check(
    'closing the library without loading leaves the current tutorial open',
    await firstGuide.isVisible()
  );
  await completeAssist(firstGuide);
  await firstNext.click();
  await completeAssist(firstGuide);
  await fresh.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  await fresh.locator('.stopButton').click();
  await fresh.waitForFunction(() =>
    ng.getComponent(document.querySelector('app-new-grid')).mechanismSrv.isAtStartPose()
  );
  await firstNext.click();
  await firstGuide.locator('.doneCard').waitFor();
  const undoFilm = filmstrip(fresh, `${out}/completion-undo`, {
    x: 1060,
    y: 58,
    width: 380,
    height: 530,
  });
  await undoFilm.during(35, 8, 'undo', () =>
    fresh.getByRole('button', { name: 'Undo', exact: true }).click()
  );
  check(
    'Undo after completion returns to the input step',
    !(await firstGuide.locator('.doneCard').isVisible()) &&
      /Step 4 of 5/.test(await firstGuide.locator('.cardLead').innerText())
  );
  await fresh.getByRole('button', { name: 'Redo', exact: true }).click();
  await firstNext.click();
  await completeAssist(firstGuide);
  await firstNext.click();
  check(
    'Redo restores the input and the learner can redo the graph exercise',
    await firstGuide.locator('.doneCard').isVisible()
  );

  const tablet = await browser.newContext({
    viewport: { width: 900, height: 1100 },
    isMobile: true,
    hasTouch: true,
  });
  await startQuiet(tablet);
  const tabletPage = await tablet.newPage();
  watch(tabletPage);
  await tabletPage.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(tabletPage);
  await openCatalog(tabletPage);
  await tabletPage.getByRole('button', { name: /^Four-Bar/ }).click();
  const tabletRoutes = tabletPage.locator('.stepChecklist .instructionLines li');
  await tabletRoutes.first().waitFor();
  const tabletDirections = await tabletRoutes.allTextContents();
  check(
    'tablet instructions put the side Edit panel first and use touch language',
    /Edit panel/.test(tabletDirections[0]) &&
      !/at the bottom/.test(tabletDirections[0]) &&
      /Press and hold/.test(tabletDirections[1]) &&
      tabletDirections.every((line) => !/click/i.test(line))
  );
  await tablet.close();

  const phone = await browser.newContext({
    viewport: { width: 390, height: 650 },
    isMobile: true,
    hasTouch: true,
  });
  await startQuiet(phone);
  const mobile = await phone.newPage();
  watch(mobile);
  await mobile.goto(base, { waitUntil: 'domcontentloaded' });
  await waitForReady(mobile);
  await openCatalog(mobile);
  await mobile.waitForFunction(() => document.activeElement?.id === 'lesson-panel-title');
  await mobile.screenshot({ path: `${out}/catalog-mobile.png`, animations: 'disabled' });
  await mobile.getByRole('button', { name: /^Four-Bar/ }).click();
  const phoneIntro = mobile.locator('app-tutorial-panel .tutorialCard');
  await phoneIntro.waitFor();
  const phoneRoutes = await phoneIntro.locator('.instructionLines li').allTextContents();
  check(
    'phone instructions put the bottom Edit panel first and use touch language',
    /Edit panel at the bottom/.test(phoneRoutes[0]) &&
      /Press and hold/.test(phoneRoutes[1]) &&
      phoneRoutes.every((line) => !/click/i.test(line))
  );
  await mobile.screenshot({ path: `${out}/checklist-mobile.png`, animations: 'disabled' });
  const phoneHint = phoneIntro.getByText('The first point you choose is one end of the link.');
  await phoneHint.scrollIntoViewIfNeeded();
  check(
    'the first four-bar hint can be reached while the phone keeps its action visible',
    await phoneIntro.evaluate((card) => {
      const body = card.querySelector('.stepBody').getBoundingClientRect();
      const hint = card.querySelector('.stepHint strong').getBoundingClientRect();
      const action = card.querySelector('.doItButton button').getBoundingClientRect();
      return (
        hint.top >= body.top &&
        hint.bottom <= body.bottom &&
        action.bottom <= card.getBoundingClientRect().bottom
      );
    })
  );
  await phoneIntro.locator('.stepBody').evaluate((body) => (body.scrollTop = 0));
  const mobileEdit = mobile.getByRole('button', { name: 'Expand Edit panel', exact: true });
  const sheetFilm = filmstrip(mobile, out + '/phone-edit-sheet');
  await sheetFilm.during(55, 8, 'open', () => mobileEdit.click());
  const phoneAddLink = mobile.getByRole('button', { name: 'Add Link', exact: true });
  await phoneAddLink.click();
  const armedLink = await mobile.evaluate(() =>
    ng.getComponent(document.querySelector('app-new-grid')).armedCanvasTool()
  );
  await phoneAddLink.click();
  check(
    'the Edit sheet opens and its Link action works while the tutorial stays visible',
    (await phoneIntro.isVisible()) &&
      (await mobile.locator('app-left-tabs .panel.edit:not(.collapsed)').isVisible()) &&
      armedLink === 'addLink'
  );
  await sheetFilm.during(55, 8, 'close', () =>
    mobile.getByRole('button', { name: 'Collapse the panel' }).click()
  );
  await openCatalog(mobile);
  await mobile.getByRole('button', { name: /^Sliding Link/ }).click();
  check(
    'touch placement directions say Press and hold',
    /Press and hold/.test(await mobile.locator('.stepChecklist').innerText())
  );
  const touchGuide = mobile.locator('app-tutorial-panel');
  check(
    'the example stays above the checklist on a phone',
    await touchGuide.locator('.stepIllustration').evaluate(illustrationIsAboveSteps)
  );
  for (let step = 1; step <= 3; step++) {
    await completeAssist(touchGuide);
    await touchGuide.locator('.nextButton').click();
  }
  check(
    'the phone grounding checklist has only the two joints',
    (await taskCheck(touchGuide, 'ground').count()) === 2 &&
      (await touchGuide.getByText(/Slider Angle/).count()) === 0
  );
  check('the builds reported no browser errors', errors.length === 0);
} finally {
  await browser.close();
  await mkdir(out, { recursive: true });
  await writeFile(`${out}/report.json`, JSON.stringify({ checks, errors }, null, 2));
}
