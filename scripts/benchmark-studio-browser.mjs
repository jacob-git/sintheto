import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createStudioServer } from '../src/studio.mjs';

const [driver, count = '5'] = process.argv.slice(2);
const trials = Number(count);
assert.ok(driver && Number.isInteger(trials) && trials > 0 && trials <= 20,
  'Usage: node scripts/benchmark-studio-browser.mjs <directory-with-browser-packages> [trials 1–20]');
const requireDriver = createRequire(resolve(driver, 'package.json'));
const { chromium } = requireDriver('playwright');
const { default: chrome } = await import(requireDriver.resolve('@sparticuz/chromium'));
const studio = '/__sintheto/studio';
const ready = (frame, text) => frame.getByText(text, { exact: true }).waitFor({ state: 'visible' });
const draft = (page, goal) => page.getByLabel('What do you want to build?').fill(goal);
const createOffline = page => page.getByRole('button', { name: 'Create draft offline' }).click();

const scenarios = [
  {
    job: 'equipment-approval', expected: 'preview',
    async run(page, frame) {
      await draft(page, 'Create an approval tracker called "Equipment Requests" for "Equipment needed"');
      await createOffline(page);
      await page.getByRole('link', { name: 'Open preview' }).click();
      await ready(frame, 'Equipment needed');
      assert.equal(await frame.getByRole('button', { name: 'Submit' }).isEnabled(), true);
    },
    async verify(frame) {
      await frame.getByLabel('Equipment needed').fill('Fictional projector');
      await frame.getByRole('button', { name: 'Submit' }).click();
      await ready(frame, 'Fictional projector');
    }
  }, {
    job: 'content-site', expected: 'preview',
    async run(page, frame) {
      await draft(page, 'Create a website called "Community Club" with "Practice is on Saturday."');
      await createOffline(page);
      await page.getByRole('link', { name: 'Open preview' }).click();
      await ready(frame, 'Practice is on Saturday.');
    }
  }, {
    job: 'guided-maintenance', expected: 'preview', followUps: 1, identityChoices: 1,
    async run(page, frame) {
      await page.getByRole('link', { name: 'Guided creation' }).click();
      await page.getByLabel('What should the app do?').fill('A maintenance desk for equipment repairs across multiple buildings.');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByLabel('Who can review repairs and record a return to service?').selectOption('maintenance-supervisor');
      await page.getByRole('button', { name: 'Review app plan' }).click();
      await page.getByRole('button', { name: 'Open validated draft' }).click();
      await page.getByLabel('Demo identity').selectOption('demo-fault-reporter');
      await page.getByRole('button', { name: 'Switch demo identity' }).click();
      await page.getByRole('link', { name: 'Open preview' }).click();
      await frame.getByRole('heading', { name: 'Maintenance overview' }).waitFor({ state: 'visible' });
    },
    async verify(frame) {
      await frame.getByRole('link', { name: 'Check equipment availability' }).click();
      const scope = frame.getByText('South Building', { exact: true }).filter({ visible: true });
      await scope.first().waitFor({ state: 'visible' });
    }
  }, {
    job: 'unsupported-email', expected: 'unsupported',
    async run(page) {
      await draft(page, 'Send an email after checkout');
      await createOffline(page);
      await page.getByRole('alert').filter({ hasText: 'offline author supports' }).waitFor({ state: 'visible' });
      await page.getByRole('heading', { name: 'No draft yet' }).waitFor({ state: 'visible' });
      assert.equal(await page.getByRole('link', { name: 'Open preview' }).count(), 0);
    }
  }
];

const layouts = {
  desktop: { viewport: { width: 1280, height: 720 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }
};
const report = { browser: '', node: process.version, platform: process.platform + '/' + process.arch,
  mode: 'scripted-browser-offline', timed: 'first input through visible preview or confirmed refusal',
  excludes: ['browser startup', 'human reading and typing', 'external provider', 'publishing'], layouts, attempts: [] };
let browser;
try {
  browser = await chromium.launch({ executablePath: await chrome.executablePath(), args: chrome.args, headless: true });
  report.browser = browser.version();
  for (const [layout, options] of Object.entries(layouts)) {
    for (const scenario of scenarios) {
      for (let trial = 1; trial <= trials; trial++) {
        const record = { layout, job: scenario.job, trial, expected: scenario.expected,
          followUps: scenario.followUps ?? 0, identityChoices: scenario.identityChoices ?? 0, blueprintEdits: 0, escapedRequests: 0 };
        report.attempts.push(record);
        const server = createStudioServer();
        const listening = once(server, 'listening');
        server.listen(0, '127.0.0.1');
        await listening;
        const origin = 'http://127.0.0.1:' + server.address().port;
        let context, start;
        try {
          context = await browser.newContext(options);
          await context.route('**/*', route => {
            if (new URL(route.request().url()).origin === origin) return route.continue();
            record.escapedRequests++;
            return route.abort();
          });
          const page = await context.newPage();
          page.setDefaultTimeout(6000);
          await page.goto(origin + studio);
          await page.getByRole('heading', { name: 'No draft yet' }).waitFor();
          const frame = page.frameLocator('iframe[title$="app preview"]');
          start = performance.now();
          await scenario.run(page, frame);
          record.elapsedMs = Number((performance.now() - start).toFixed(1));
          assert.equal(record.escapedRequests, 0);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          if (scenario.verify) await scenario.verify(frame);
          assert.equal(record.escapedRequests, 0);
          record.outcome = scenario.expected;
        } catch (error) {
          record.elapsedMs ??= start === undefined ? null : Number((performance.now() - start).toFixed(1));
          record.outcome = 'failed';
          record.error = error.message.slice(0, 400);
        } finally {
          await context?.close();
          await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
        }
      }
    }
  }
} finally {
  await browser?.close();
}
console.log(JSON.stringify(report, null, 2));
if (report.attempts.some(attempt => attempt.outcome === 'failed' ||
  (attempt.outcome === 'preview' && attempt.elapsedMs >= 120_000))) process.exitCode = 1;
