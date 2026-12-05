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
const css = { noanim: '*,*::before,*::after{animation:none!important;transition:none!important}', entrances: '.slider-mark .slider-block,.slider-mark .slider-plate,.slider-mark .slider-arrows,.cylinder-mark{animation:none!important}' }[process.env.ARM];
if (css) await context.addInitScript((rule) => {
  const add = () => { const style = document.createElement('style'); style.textContent = rule; (document.head ?? document.documentElement).appendChild(style); };
  if (document.documentElement) add(); else document.addEventListener('readystatechange', add, { once: true });
}, css);
const page = await context.newPage();

const race = (p, ms) => Promise.race([p.then(() => 'ok', (e) => 'error'), new Promise((r) => setTimeout(() => r('TIMEOUT'), ms))]);
let outcome = await race(openMechanism(page, `${process.env.URL}/?${payloads['Dev_Object_Gallery']}`, { timeout: 20000 }), 22000);
if (outcome === 'ok') outcome = await race(page.getByRole('button', { name: 'Project menu', exact: true }).click({ timeout: 10000 }), 12000);
console.log('outcome', outcome);
process.exit(outcome === 'ok' ? 0 : 3);
