// Temporary: one fresh browser, one gallery load and one click, traced; exits 0 when it answers.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { openMechanism } from './app-ready.mjs';
import { ALL_LINKAGES as payloads } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';
mkdirSync('artifacts/traces', { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await startQuiet(context);
const page = await context.newPage();
const tracePath = `artifacts/traces/${process.env.ATTEMPT}.json`;
await browser.startTracing(page, {
  path: tracePath,
  categories: ['devtools.timeline', 'blink', 'v8', 'toplevel', 'loading', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.stack', 'blink.user_timing', 'cc', 'gpu', 'renderer.scheduler', 'ipc', 'mojom'],
});
const race = (p, ms) => Promise.race([p.then(() => 'ok', (e) => 'error'), new Promise((r) => setTimeout(() => r('TIMEOUT'), ms))]);
let outcome = await race(openMechanism(page, `${process.env.URL}/?${payloads['Dev_Object_Gallery']}`, { timeout: 20000 }), 22000);
if (outcome === 'ok') outcome = await race(page.getByRole('button', { name: 'Project menu', exact: true }).click({ timeout: 10000 }), 12000);
console.log('outcome', outcome);
const stopped = await race(browser.stopTracing(), 60000);
console.log('trace', stopped);
if (outcome === 'ok') { const { unlinkSync } = await import('node:fs'); try { unlinkSync(tracePath); } catch {} }
process.exit(outcome === 'ok' ? 0 : 3);
