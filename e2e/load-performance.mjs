/**
 * Production first-load and lazy-chunk regression guard.
 *
 * Serves `dist/pmksweb` over HTTP/2 + Brotli (matching Netlify's delivery, or
 * targets `PMKS_PROD_URL` when set), times cold loads on Desktop, Slow 4G and
 * 3G, checks that deferred assets do not leak into the initial download, and
 * exercises the lazy-loaded panels and dialogs in the production build.
 *
 * Run `npm run build` first, then:
 *   node e2e/load-performance.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium } from 'playwright';
import './headless-chromium.mjs';
import { TEMPLATE_LINKAGES as payloads } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';

const DIST_DIR = path.resolve(process.env.PMKS_DIST_DIR ?? 'dist/pmksweb');
const OUT = 'artifacts/load-performance';
fs.mkdirSync(OUT, { recursive: true });

const BUDGETS = {
  beforeReadyKb: Number(process.env.PMKS_MAX_INITIAL_KB ?? 650),
  slow4gReadyMs: Number(process.env.PMKS_MAX_SLOW4G_MS ?? 5200),
  threeGReadyMs: Number(process.env.PMKS_MAX_3G_MS ?? 9800),
};

const PROFILES = {
  desktop: null,
  slow4g: { down: 1.6e6 / 8, up: 750e3 / 8, rtt: 150, cpu: 4 },
  '3g': { down: 750e3 / 8, up: 250e3 / 8, rtt: 300, cpu: 4 },
};

const MIME = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

/** Serve `dist/pmksweb` with Brotli compression over HTTP/2 (falling back to HTTP/1.1). */
async function startStaticServer(root) {
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error(`Missing ${path.join(root, 'index.html')}. Run \`npm run build\` first.`);
  }
  const cache = new Map();
  const handle = (req, res) => {
    const cleanPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(root, cleanPath);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(root, 'index.html');
    }
    const type = MIME[path.extname(file)] || 'application/octet-stream';
    let body = fs.readFileSync(file);
    const headers = { 'content-type': type };
    if (
      /text|javascript|json|svg|manifest/.test(type) &&
      /br/.test(req.headers['accept-encoding'] ?? '')
    ) {
      if (!cache.has(file)) {
        cache.set(
          file,
          zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } })
        );
      }
      body = cache.get(file);
      headers['content-encoding'] = 'br';
    }
    res.writeHead(200, headers);
    res.end(body);
  };

  let tmpDir;
  let server;
  let protocol = 'http';
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmks-load-perf-'));
    const keyPath = path.join(tmpDir, 'key.pem');
    const certPath = path.join(tmpDir, 'cert.pem');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
      ],
      { stdio: 'ignore' }
    );
    server = http2.createSecureServer(
      { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) },
      handle
    );
    protocol = 'https';
  } catch {
    server = http.createServer(handle);
  }

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `${protocol}://localhost:${port}/`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function measureProfile(browser, baseUrl, name, profile) {
  const ctx = await browser.newContext(
    profile
      ? {
          ignoreHTTPSErrors: true,
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 3,
        }
      : { ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } }
  );
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (profile) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: profile.rtt,
      downloadThroughput: profile.down,
      uploadThroughput: profile.up,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  }

  const reqs = new Map();
  let readyAt = null;
  let beforeReadyBytes = 0;
  let totalBytes = 0;

  cdp.on('Network.responseReceived', (e) => {
    reqs.set(e.requestId, {
      url: e.response.url,
      protocol: e.response.protocol,
      encoding:
        e.response.headers['content-encoding'] || e.response.headers['Content-Encoding'] || '',
      beforeReady: readyAt === null,
    });
  });
  cdp.on('Network.loadingFinished', (e) => {
    const r = reqs.get(e.requestId);
    if (!r) return;
    r.bytes = e.encodedDataLength;
    totalBytes += e.encodedDataLength;
    if (readyAt === null) {
      beforeReadyBytes += e.encodedDataLength;
    }
  });

  const t0 = Date.now();
  await page.goto(baseUrl, { waitUntil: 'commit', timeout: 120000 });
  await page.waitForFunction(
    () =>
      Boolean(document.querySelector('app-new-grid svg') && !document.getElementById('bootSplash')),
    null,
    { timeout: 120000, polling: 50 }
  );
  readyAt = Date.now();
  const readyMs = readyAt - t0;
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  const idleMs = Date.now() - t0;
  const fcpMs = await page.evaluate(
    () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null
  );

  const list = [...reqs.values()];
  await ctx.close();
  return {
    name,
    protocol: list[0]?.protocol ?? 'unknown',
    fcpMs: fcpMs === null ? null : Math.round(fcpMs),
    readyMs,
    idleMs,
    beforeReadyKb: Number((beforeReadyBytes / 1024).toFixed(1)),
    totalKb: Number((totalBytes / 1024).toFixed(1)),
    requestCount: list.length,
    apexBeforeReady: list.some((r) => r.beforeReady && r.url.includes('apexcharts')),
    googleFontsRequests: list
      .filter((r) => /fonts\.g(oogleapis|static)\.com/.test(r.url))
      .map((r) => r.url),
    pageErrors,
  };
}

/** Verify lazy panels and dialogs still load and render on demand in the production build. */
async function verifyLazyFlows(browser, baseUrl) {
  const ctx = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 900 },
  });
  await startQuiet(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  const fourBarUrl = `${baseUrl}?${payloads['4-Bar']}`;
  await page.goto(fourBarUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () =>
      Boolean(document.querySelector('[id^="joint_"]') && !document.getElementById('bootSplash')),
    null,
    { timeout: 20000, polling: 50 }
  );

  // Kinematic Analysis (@defer AnalysisPanelComponent + on-demand ApexCharts)
  await page.locator('app-top-bar .tabButton').nth(2).click();
  await page.locator('app-analysis-panel').waitFor({ state: 'visible' });
  await page.locator('#joint_C, [id^="joint_"]').first().click({ force: true });
  await page.locator('app-analysis-panel .graphHeader').first().waitFor({ state: 'visible' });
  await page.locator('app-analysis-panel .apexcharts-svg').first().waitFor({ state: 'visible' });
  const chartRenderErrors = await page.locator('app-analysis-panel .chart-render-error').count();
  check(
    'lazy Kinematic Analysis panel renders on-demand chart without errors',
    chartRenderErrors === 0,
    chartRenderErrors === 0 ? undefined : `found ${chartRenderErrors} .chart-render-error`
  );

  // Export data drawer (@defer ExportPanelComponent)
  await page
    .locator('app-top-bar .exportButton, app-top-bar button:has-text("Export")')
    .first()
    .click();
  await page.locator('app-export-panel').waitFor({ state: 'visible' });
  check('lazy Export Data drawer renders', true);
  await page.keyboard.press('Escape');

  // Synthesis (@defer SynthesisPanelComponent)
  await page.locator('app-top-bar .tabButton').nth(0).click();
  await page.locator('app-synthesis-panel').waitFor({ state: 'visible' });
  check('lazy Synthesis panel renders', true);

  // Back to Edit, then project menu -> Settings, Help, Library, CAD Export
  await page.locator('app-top-bar .tabButton').nth(1).click();
  const openMenuItem = async (text) => {
    await page.locator('app-top-bar .iconButton').first().click();
    await page.locator(`.projectMenu .menuItem:has-text("${text}")`).first().click();
  };

  await openMenuItem('Settings');
  await page.locator('app-settings-panel').waitFor({ state: 'visible' });
  check('lazy Settings drawer renders', true);
  await page.keyboard.press('Escape');

  await openMenuItem('Help');
  await page.locator('app-help-panel').waitFor({ state: 'visible' });
  check('lazy Help drawer renders', true);
  await page.keyboard.press('Escape');

  await openMenuItem('Mechanism Library');
  await page.locator('app-templates').waitFor({ state: 'visible' });
  check('lazy Mechanism Library dialog renders', true);
  await page.keyboard.press('Escape');
  await page.locator('app-templates').waitFor({ state: 'hidden' });

  await openMenuItem('CAD export');
  await page.locator('app-drawing-export').waitFor({ state: 'visible' });
  check('lazy CAD export dialog renders', true);
  await page.keyboard.press('Escape');

  check('zero page errors across lazy flows', pageErrors.length === 0, pageErrors.join('; '));
  await ctx.close();
}

const server = process.env.PMKS_PROD_URL ? null : await startStaticServer(DIST_DIR);
const baseUrl = process.env.PMKS_PROD_URL ?? server.url;
const browser = await chromium.launch();

try {
  // Warm server brotli cache once before timing.
  const warmCtx = await browser.newContext({ ignoreHTTPSErrors: true });
  const warmPage = await warmCtx.newPage();
  await warmPage.goto(baseUrl, { waitUntil: 'networkidle' });
  await warmCtx.close();

  const report = { baseUrl, budgets: BUDGETS, profiles: {} };
  for (const [name, profile] of Object.entries(PROFILES)) {
    const result = await measureProfile(browser, baseUrl, name, profile);
    report.profiles[name] = result;
    console.log(
      `[load-perf] ${name.padEnd(7)} proto=${result.protocol} FCP=${result.fcpMs}ms ready=${result.readyMs}ms idle=${result.idleMs}ms beforeReady=${result.beforeReadyKb}kB total=${result.totalKb}kB reqs=${result.requestCount}`
    );
    check(
      `${name}: zero page errors`,
      result.pageErrors.length === 0,
      result.pageErrors.join('; ')
    );
    check(
      `${name}: no Google Fonts requests`,
      result.googleFontsRequests.length === 0,
      result.googleFontsRequests.join(', ')
    );
    if (name !== 'desktop') {
      check(
        `${name}: ApexCharts deferred past app ready`,
        !result.apexBeforeReady,
        result.apexBeforeReady ? 'apexcharts downloaded before ready' : ''
      );
      check(
        `${name}: bytes before ready <= ${BUDGETS.beforeReadyKb} kB`,
        result.beforeReadyKb <= BUDGETS.beforeReadyKb,
        `${result.beforeReadyKb} kB`
      );
    }
  }

  check(
    `slow4g: app ready <= ${BUDGETS.slow4gReadyMs} ms`,
    report.profiles.slow4g.readyMs <= BUDGETS.slow4gReadyMs,
    `${report.profiles.slow4g.readyMs} ms`
  );
  check(
    `3g: app ready <= ${BUDGETS.threeGReadyMs} ms`,
    report.profiles['3g'].readyMs <= BUDGETS.threeGReadyMs,
    `${report.profiles['3g'].readyMs} ms`
  );

  await verifyLazyFlows(browser, baseUrl);
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
  if (server) await server.close();
}

const failed = checks.filter((c) => !c.ok);
console.log(`\nSummary: ${checks.length - failed.length}/${checks.length} passed`);
if (failed.length > 0) process.exit(1);
