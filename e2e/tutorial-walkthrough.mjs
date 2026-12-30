/** Use the visible controls, including every placement and graph gesture, without step assistance.
 * Force Analysis is covered by tutorial-learning.mjs, including both measured peaks. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chooseLesson } from './tutorial-catalog.mjs';
import { filmstrip } from './filmstrip.mjs';
import { waitForReady } from './app-ready.mjs';
const { chromium } = await import(
  (process.env.PMKS_PLAYWRIGHT_DIR ?? '/tmp/pmks-playwright') + '/node_modules/playwright/index.mjs'
);
const out = 'artifacts/tutorial-walkthrough';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const failures = [];
async function walk(id) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.on('pageerror', (e) => failures.push(id + ': ' + e.message));
  page.setDefaultTimeout(3500);
  const locate = (s) => page.locator(s);
  const card = locate('.tutorialCard');
  const pause = (n = 180) => page.waitForTimeout(n);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const click = async (el) => {
    await el.first().click();
    await pause();
  };
  const shot = (name) => page.screenshot({ path: out + '/' + id + '-' + name + '.png' });
  const edit = (name) =>
    click(locate('app-edit-panel button-block').filter({ hasText: name }).locator('button'));
  const at = async (x, y) => {
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.click(x, y);
    await pause();
  };
  const joint = (name) => locate('#joint_' + name);
  const pos = async (name) => {
    const r = await joint(name).boundingBox();
    assert(r, name);
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  const select = (name) => click(joint(name));
  const link = async (a, b, f = 0.5) => {
    const p = await pos(a),
      q = await pos(b);
    await at(...p.map((x, i) => x * (1 - f) + q[i] * f));
  };
  const toggle = (name) => click(page.getByRole('switch', { name, exact: true }));
  const ground = async (name) => {
    await select(name);
    await toggle('Grounded');
  };
  const type = (name) => click(locate('app-edit-panel').getByText(name, { exact: true }));
  const attach = async (name, x, y, kind = 'Link') => {
    await select(name);
    await edit(kind);
    await at(x, y);
  };
  const next = async () => {
    await pause(300);
    await shot((await card.locator('.stepCount').innerText()).replaceAll(' ', '-'));
    await click(card.locator('.nextButton button'));
    await pause(250);
  };
  const play = async () => {
    await click(locate('.playButton'));
    await pause(500);
  };
  const drag = async (a, b) => {
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move(...b, { steps: 12 });
    await page.mouse.up();
    await pause(420);
  };
  const moveC = async (dx = 0, dy = 30) => {
    const [x, y] = await pos('C');
    await drag([x, y], [x + dx, y + dy]);
  };
  const scrub = async () => {
    const r = await locate('.rowScrubber').boundingBox();
    await drag([r.x + 12, r.y + r.height / 2], [r.x + r.width * 0.4, r.y + r.height / 2]);
  };
  try {
    await page.addInitScript(() => localStorage.setItem('tutorialAutoAdvance', 'false'));
    await page.goto(process.env.PMKS_BASE_URL ?? 'http://localhost:4200', {
      waitUntil: 'networkidle',
      timeout: 15000,
    });
    await waitForReady(page);
    await click(button('Project menu'));
    await click(locate('#tutorialButton'));
    await chooseLesson(page, id);
    await card.waitFor();
    await pause(450);
    if (['four-bar', 'slider-crank', 'slotted-lever'].includes(id)) {
      await edit('Link');
      await at(475, 470);
      await at(475, 380);
      await next();
    }
    if (['kinematic', 'six-bar'].includes(id)) {
      await link('B', 'C');
      await edit('Tracer');
      if (id === 'kinematic') {
        await select('E');
        await click(
          locate('app-edit-panel .velocityCue').getByRole('button', {
            name: 'Velocity',
            exact: true,
          })
        );
      }
      await next();
    }
    switch (id) {
      case 'four-bar': {
        await attach('B', 710, 250);
        await attach('C', 805, 470);
        await next();
        await ground('D');
        await ground('A');
        await next();
        await toggle('Driven Input');
        await play();
        await click(locate('.stopButton'));
        await next();
        const jointPosition = () =>
          joint('C').evaluate((pin) => {
            const position = pin.closest('svg');
            return ['x', 'y'].map(
              (axis) => Math.round(Number(position.getAttribute(axis)) * 100) / 100
            );
          });
        const beforeMove = await jointPosition();
        const [jointX, jointY] = await pos('C');
        await drag([jointX, jointY], [jointX + 1, jointY]);
        assert.equal(await card.locator('.taskList li.done').count(), 0);
        const tuning = filmstrip(page, out + '/four-bar-tuning');
        await tuning.during(55, 9, 'drag-c', () => moveC(65, 0));
        const afterMove = await jointPosition();
        assert.notDeepEqual(afterMove, beforeMove);
        await button('Undo').and(locate('.tutorialHistory')).waitFor();
        await click(button('Undo'));
        assert.deepEqual(await jointPosition(), beforeMove);
        assert.equal(await card.locator('.taskList li').count(), 2);
        assert.equal(await card.locator('.tipLine').count(), 0);
        await next();
        await page.setViewportSize({ width: 900, height: 900 });
        await click(button(/^Kinematic Analysis/));
        assert.equal(await locate('.rowScrubber.tutorialScrub').count(), 0);
        await select('B');
        assert.ok(
          await page
            .getByText(/^Kinematics of Joint B/)
            .first()
            .isVisible()
        );
        const velocity = locate('app-analysis-graph-section').filter({
          has: page.getByRole('button', { name: /^Velocity/ }),
        });
        await locate('.rowScrubber.tutorialScrub').waitFor();
        const velocityScrub = filmstrip(page, out + '/four-bar-velocity');
        await velocityScrub.shot('highlighted-handle');
        await velocityScrub.during(55, 9, 'scrub', scrub);
        assert.equal(await locate('.rowScrubber.tutorialScrub').count(), 1);
        await click(card.getByRole('button', { name: 'Do this step for me', exact: true }));
        assert.equal(await locate('.rowScrubber.tutorialScrub').count(), 0);
        assert.equal(await velocity.locator('.statsRow .readingCue').count(), 1);
        assert.match(
          await velocity
            .locator('.statsRow')
            .filter({ has: locate('.readingCue') })
            .innerText(),
          /^Y/
        );
        break;
      }
      case 'slider-crank':
        await attach('B', 820, 470);
        await next();
        await select('C');
        await type('Pin-in-slot');
        await toggle('Grounded');
        await next();
        await ground('A');
        await toggle('Driven Input');
        await play();
        break;
      case 'slotted-lever': {
        await edit('Link');
        await at(770, 430);
        await at(320, 270);
        await next();
        assert.match(await card.locator('.tipLine').innerText(), /drag Joint B onto Link CD/);
        const c = await pos('C');
        const d = await pos('D');
        const slot = c.map((value, i) => value + (d[i] - value) * 0.64);
        const pin = await pos('B');
        const drop = filmstrip(page, out + '/slotted-lever-drop');
        await drop.during(55, 9, 'drag-joint-b', () => drag(pin, slot));
        await next();
        await ground('A');
        await shot('drive-a');
        await toggle('Driven Input');
        assert.equal(await card.locator('.taskList li.done').count(), 2);
        assert.match(await card.locator('.taskList li').nth(2).innerText(), /Joint C/);
        await ground('C');
        await play();
        break;
      }
      case 'scotch-yoke': {
        await select('C');
        await type('Prismatic');
        await toggle('Grounded');
        await next();
        assert.equal(await card.locator('.stepCount').innerText(), 'Step 2 of 3');
        assert.match(await card.locator('.tipLine').innerText(), /one grounded revolute joint/);
        const disc = page.getByRole('switch', { name: 'Draw as a Disc', exact: true });
        await link('A', 'B');
        assert.equal(await disc.isDisabled(), true);
        await ground('A');
        assert.equal(await card.locator('.taskList li.done').count(), 1);
        await link('A', 'B');
        assert.equal(await disc.isEnabled(), true);
        await locate('.shapeToggle.tutorial-next').waitFor();
        const [ax, ay] = await pos('A');
        const [bx, by] = await pos('B');
        const menu = filmstrip(page, out + '/scotch-yoke-menu');
        await menu.during(30, 6, 'draw-disc', () =>
          page.mouse.click((ax + bx) / 2, (ay + by) / 2, { button: 'right' })
        );
        const discRow = locate('.cm-row.cm-tutorial-next').filter({ hasText: 'Drawn as a Disc' });
        await discRow.waitFor();
        await page.keyboard.press('Escape');
        await discRow.waitFor({ state: 'hidden' });
        await disc.click();
        await next();
        assert.equal(await card.locator('.stepCount').innerText(), 'Step 3 of 3');
        await select('A');
        await toggle('Driven Input');
        const motion = filmstrip(page, out + '/scotch-yoke-playback');
        await motion.during(130, 9, 'disc-driving-yoke', play);
        const rider = locate('path[id="AB__rider"]');
        assert.doesNotMatch(await rider.getAttribute('d'), /\sL\s/);
        break;
      }
      case 'cylinder-link': {
        const [x, y] = await pos('B');
        await attach('B', x + 210, y + 170, 'Cylinder');
        await next();
        await ground('C');
        await select('D');
        await toggle('Driven Input');
        await play();
        break;
      }
      case 'bell-crank': {
        const setup = page.locator('app-playback-bar .rowAction', { hasText: 'Analysis Setup' });
        await setup.and(locate('.tutorialSetup')).waitFor();
        assert.notEqual(
          await setup.evaluate((button) => getComputedStyle(button).boxShadow),
          'none'
        );
        await shot('analysis-setup-cue');
        await click(setup);
        assert.equal(await setup.and(locate('.tutorialSetup')).count(), 0);
        await next();
        await select('B');
        await type('Welded');
        await next();
        await play();
        break;
      }
      case 'six-bar': {
        const [x, y] = await pos('E');
        await attach('E', x + 200, y - 210);
        await attach('F', x + 320, y + 35);
        await next();
        await ground('G');
        await play();
        break;
      }
      case 'kinematic':
        await shot('play-cue');
        const cue = card.locator('.control.iconOnly').first();
        assert.equal(await cue.locator('mat-icon').innerText(), 'play_arrow');
        const color = (el) => el.evaluate((node) => getComputedStyle(node).backgroundColor);
        assert.equal(await color(cue), await color(locate('.playButton')));
        await play();
        await click(locate('.stopButton'));
        await next();
        await click(button(/^Kinematic Analysis/));
        await select('E');
        await link('B', 'C', 0.3);
        assert.equal(await locate('.readingCue').count(), 0);
        assert.equal(await card.locator('li.done').count(), 1);
        await select('E');
        await click(button('X & Y Components'));
        assert.equal(await locate('.readingCue').count(), 0);
        await click(button('Magnitude'));
        await scrub();
        assert.match(await locate('.statsInlineItem.readingCue').innerText(), /MAX/i);
        await next();
        assert.equal(await locate('.readingCue').count(), 0);
        // Change the graph to Link BCE, then click a real marker. That gesture must count.
        await link('B', 'C', 0.3);
        await click(locate('.poiMarker:not(.covered)'));
        await shot('marker-on-link');
        assert.equal(await card.locator('li.done').count(), 1);
        await select('E');
        await next();
        await shot('before-drag');
        const speeds = card.locator('.readingComparison dd');
        const initial = await speeds.first().innerText();
        assert.match(await locate('.statsInlineItem.readingCue').innerText(), /MIN/i);
        await moveC();
        await pause(500);
        const graph = locate('.statsTable.comparing').first();
        assert.equal(await graph.locator('.readingCue').count(), 2);
        const minimum = graph.locator('.statsValue').last();
        const previous = graph.locator('.statsBefore').last();
        assert.equal(await speeds.first().innerText(), initial);
        assert.equal(await speeds.first().innerText(), await previous.innerText());
        assert.equal(await speeds.last().innerText(), await minimum.innerText());
        await click(button('X & Y Components'));
        await click(button('Magnitude'));
        assert.equal(await previous.innerText(), initial);
        await next();
        await link('B', 'C', 0.3);
        await page
          .getByText(/^Kinematics of Link BCE/)
          .first()
          .waitFor();
        break;
    }
    await next();
    await card.locator('.learned').waitFor();
    assert.equal(await card.locator('.tipLine .control mat-icon').innerText(), 'menu');
    assert.equal(await locate('.readingCue').count(), 0);
    await shot('complete');
    console.log('PASS', id);
  } catch (e) {
    await shot('failure');
    console.error(
      id,
      await card.innerText({ timeout: 500 }).catch(() => ''),
      e.message.slice(0, 450)
    );
    failures.push(id);
  } finally {
    await page.close();
  }
}
const lessons = process.argv.slice(2);
try {
  for (const id of lessons.length
    ? lessons
    : [
        'four-bar',
        'slider-crank',
        'slotted-lever',
        'scotch-yoke',
        'cylinder-link',
        'bell-crank',
        'six-bar',
        'kinematic',
      ])
    await walk(id);
} finally {
  await browser.close();
}
assert.deepEqual(failures, []);
