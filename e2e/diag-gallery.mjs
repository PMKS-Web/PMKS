// Temporary: what the page is doing when the gallery's first click hangs on CI.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { openMechanism } from './app-ready.mjs';
import { ALL_LINKAGES as payloads } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';
const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/diag-gallery';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await startQuiet(context);
const page = await context.newPage();
const log = [];
const note = (...a) => { const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); log.push(line); console.log(line); };
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') note('console', m.type(), m.text().slice(0, 300)); });
page.on('pageerror', (e) => note('pageerror', String(e).slice(0, 300)));
await page.addInitScript(() => {
  window.__long = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ type: 'longtask', buffered: true });
  window.__raf = 0;
  const tick = () => { window.__raf++; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__timers = 0;
  const original = window.setTimeout;
  window.setTimeout = function (...args) { window.__timers++; return original.apply(this, args); };
});
const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r('TIMEOUT'), ms))]);
const t0 = Date.now();
const ready = await openMechanism(page, `${BASE}/?${payloads['Dev_Object_Gallery']}`);
note('ready ms', ready);
for (let round = 0; round < 4; round++) {
  const before = await metrics();
  const r0 = await withTimeout(page.evaluate(() => ({ raf: window.__raf, timers: window.__timers, long: window.__long.length, vis: document.visibilityState })), 5000);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
  await new Promise((r) => setTimeout(r, 3000));
  const { profile } = await cdp.send('Profiler.stop');
  const after = await metrics();
  const r1 = await withTimeout(page.evaluate(() => ({ raf: window.__raf, timers: window.__timers, long: window.__long.slice(-8) })), 5000);
  const delta = Object.fromEntries(['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount', 'Nodes', 'JSHeapUsedSize'].map((k) => [k, +((after[k] ?? 0) - (before[k] ?? 0)).toFixed(3)]));
  const self = new Map();
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000); });
  note(`round ${round} at ${Date.now() - t0}ms`, { before: r0, after: r1, delta, top: [...self].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${v.toFixed(0)}ms ${k}`) });
  writeFileSync(`${OUT}/profile-${round}.cpuprofile`, JSON.stringify(profile));
}
try {
  const c = Date.now();
  await page.getByRole('button', { name: 'Project menu', exact: true }).click({ timeout: 15000 });
  note('click ok ms', Date.now() - c);
} catch (e) { note('click failed', String(e).slice(0, 200)); }
const shot = await withTimeout(page.screenshot({ path: `${OUT}/after.png`, timeout: 15000 }).then(() => 'ok', (e) => String(e).slice(0, 120)), 20000);
note('screenshot', shot);
writeFileSync(`${OUT}/log.txt`, log.join('\n'));
await browser.close();
