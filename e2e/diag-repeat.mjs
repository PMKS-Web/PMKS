// Temporary: how often a fresh browser freezes on the gallery, out of N.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const N = Number(process.env.ATTEMPTS ?? 8);
const arms = { default: { ARM: 'default', URL: 'http://localhost:4200' }, entrances: { ARM: 'entrances', URL: 'http://localhost:4200' }, mainthread: { ARM: 'default', URL: 'http://localhost:4300' } };
const results = [];
const tally = Object.fromEntries(Object.keys(arms).map((k) => [k, [0, 0]]));
for (let i = 0; i < N * 3; i++) {
  const arm = Object.keys(arms)[i % 3];
  const started = Date.now();
  const child = spawn(process.execPath, ['e2e/diag-once.mjs'], { detached: true, stdio: 'ignore', env: { ...process.env, ...arms[arm], ATTEMPT: String(i) } });
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} resolve('HUNG'); }, 40000);
    child.on('exit', (code) => { clearTimeout(timer); resolve(code === 0 ? 'ok' : code === 3 ? 'HUNG' : `exit ${code}`); });
  });
  results.push(`${arm} ${outcome} ${Date.now() - started}ms`);
  tally[arm][1]++;
  if (outcome === 'HUNG') tally[arm][0]++;
  console.log(i, arm, outcome, Date.now() - started);
}
mkdirSync('artifacts', { recursive: true });
const summary = Object.entries(tally).map(([k, [h, n]]) => `${k} ${h}/${n}`).join(', ');
writeFileSync(`artifacts/repeat-${process.env.VARIANT}.txt`, `${process.env.VARIANT}: ${summary}\n${results.join('\n')}\n`);
console.log(`${process.env.VARIANT}: ${summary}`);
