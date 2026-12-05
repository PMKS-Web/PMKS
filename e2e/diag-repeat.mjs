// Temporary: how often a fresh browser freezes on the gallery, out of N.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const N = Number(process.env.ATTEMPTS ?? 8);
const results = [];
for (let i = 0; i < N; i++) {
  const started = Date.now();
  const child = spawn(process.execPath, ['e2e/diag-once.mjs'], { detached: true, stdio: 'ignore' });
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} resolve('HUNG'); }, 40000);
    child.on('exit', (code) => { clearTimeout(timer); resolve(code === 0 ? 'ok' : `exit ${code}`); });
  });
  results.push(`${outcome} ${Date.now() - started}ms`);
  console.log(i, outcome, Date.now() - started);
}
mkdirSync('artifacts', { recursive: true });
const hung = results.filter((r) => r.startsWith('HUNG')).length;
writeFileSync(`artifacts/repeat-${process.env.VARIANT}.txt`, `${process.env.VARIANT}: ${hung}/${N} hung\n${results.join('\n')}\n`);
console.log(`${process.env.VARIANT}: ${hung}/${N} hung`);
