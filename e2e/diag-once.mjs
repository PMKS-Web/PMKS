// Temporary: one fresh browser, one gallery load and one click; exits 0 when it answers.
import { chromium } from 'playwright';
import { openMechanism } from './app-ready.mjs';
import { ALL_LINKAGES as payloads } from './template-payloads.mjs';
import { startQuiet } from './quiet-start.mjs';
const browser = await chromium.launch({ args: (process.env.ARGS ?? '').split(' ').filter(Boolean) });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await startQuiet(context);
const page = await context.newPage();
await openMechanism(page, `${process.env.URL}/?${payloads['Dev_Object_Gallery']}`, { timeout: 20000 });
await page.getByRole('button', { name: 'Project menu', exact: true }).click({ timeout: 10000 });
await browser.close();
process.exit(0);
