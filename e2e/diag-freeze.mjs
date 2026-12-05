// Temporary: where the main thread is when the gallery's first load freezes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { openMechanism } from './app-ready.mjs';
import { ALL_LINKAGES as payloads } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';
const BASE = process.env.PMKS_BASE_URL ?? 'http://localhost:4200';
const OUT = 'artifacts/diag-freeze';
mkdirSync(OUT, { recursive: true });
const log = [];
const note = (...a) => { const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); log.push(line); console.log(line); writeFileSync(`${OUT}/log.txt`, log.join('\n')); };
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await startQuiet(context);
const page = await context.newPage();
page.on('console', (m) => { if (m.type() === 'error') note('console', m.text().slice(0, 300)); });
page.on('pageerror', (e) => note('pageerror', String(e).slice(0, 300)));
const cdp = await context.newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
await cdp.send('Profiler.start');
const t0 = Date.now();
const withTimeout = (p, ms) => Promise.race([p.then(() => 'ok', (e) => 'error ' + String(e).slice(0, 150)), new Promise((r) => setTimeout(() => r('TIMEOUT'), ms))]);
const ready = await withTimeout(openMechanism(page, `${BASE}/?${payloads['Dev_Object_Gallery']}`), 40000);
note('ready', ready, Date.now() - t0);
const click = ready === 'ok' ? await withTimeout(page.getByRole('button', { name: 'Project menu', exact: true }).click({ timeout: 20000 }), 25000) : 'skipped';
note('click', click, Date.now() - t0);
const fonts = await withTimeout(page.evaluate(() => [...document.fonts].map((f) => `${f.family} ${f.weight} ${f.status}`)).then((v) => note('fonts', v)), 3000);
note('fonts probe', fonts);
if (ready !== 'ok' || click !== 'ok') {
  // Interrupt whatever is running and say where it is.
  await cdp.send('Debugger.enable');
  const paused = new Promise((r) => cdp.once('Debugger.paused', r));
  await cdp.send('Debugger.pause');
  const event = await withTimeout(paused.then((e) => { note('paused', e.reason, e.callFrames.slice(0, 40).map((f) => `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.location.lineNumber + 1}`)); }), 10000);
  note('pause result', event);
  for (const f of (await cdp.send('Debugger.getStackTrace').catch(() => ({}))).callFrames ?? []) note('frame', f.functionName);
}
const stopped = await withTimeout(cdp.send('Profiler.stop').then(({ profile }) => {
  writeFileSync(`${OUT}/load.cpuprofile`, JSON.stringify(profile));
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map(); profile.nodes.forEach((n) => (n.children ?? []).forEach((c) => parent.set(c, n.id)));
  const self = new Map(), total = new Map();
  profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i] ?? 0) / 1000;
    const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`;
    self.set(name(byId.get(id)), (self.get(name(byId.get(id))) ?? 0) + dt);
    const seen = new Set();
    for (let at = id; at !== undefined; at = parent.get(at)) { const k = name(byId.get(at)); if (!seen.has(k)) { seen.add(k); total.set(k, (total.get(k) ?? 0) + dt); } }
  });
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${v.toFixed(0)}ms ${k}`);
  note('self', top(self)); note('inclusive', top(total));
}), 30000);
note('profile', stopped);
await withTimeout(browser.close(), 10000);
process.exit(0);
