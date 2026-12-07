import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const [project, output, driver, only] = process.argv.slice(2);
assert.ok(project && output && driver, 'Usage: node scripts/check-flagships-browser.mjs <repo> <screenshots> <directory-with-browser-packages> [desktop|phone]');
assert.ok(!only || ['desktop', 'phone'].includes(only), 'Choose desktop or phone');
const requireDriver = createRequire(resolve(driver, 'package.json'));
const { chromium } = requireDriver('playwright');
const { default: chrome } = await import(requireDriver.resolve('@sparticuz/chromium'));
const shots = resolve(output);
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: await chrome.executablePath(), args: chrome.args, headless: true });
console.log('Chromium:', browser.version());

try {
  for (const [mode, viewport] of Object.entries({ desktop: { width: 1280, height: 720 }, phone: { width: 390, height: 844 } })) {
    if (only && only !== mode) continue;
    const server = spawn(process.execPath, ['src/cli.mjs', 'showcase', '--port', '0'], { cwd: project, stdio: ['ignore', 'pipe', 'inherit'] });
    const context = await browser.newContext({ viewport, ...(mode === 'phone' ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}) });
    try {
      const origin = await new Promise((resolve, reject) => {
        let stdout = '';
        const timeout = setTimeout(() => reject(Error('Showcase startup timed out')), 5000);
        server.once('error', reject); server.once('exit', reject);
        server.stdout.on('data', data => {
          stdout += data; const link = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
          if (link) { clearTimeout(timeout); resolve(link); }
        });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(2500);
      const screenshot = async name => {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name + ' has horizontal page overflow');
        await page.screenshot({ path: resolve(shots, mode + '-' + name + '.png') });
      };
      const go = route => page.goto(origin + route);
      const focus = async () => page.evaluate(() => ({
        id: document.activeElement.id, name: document.activeElement.name,
        label: document.activeElement.getAttribute('aria-label'),
        text: document.activeElement.textContent.trim().slice(0, 140)
      }));
      const waitForFocus = (attribute, value) => page.waitForFunction(
        ([attribute, value]) => document.activeElement?.getAttribute(attribute) === value, [attribute, value]);
      const text = loc => loc.innerText();
      const confirmation = page.getByRole('status').filter({ hasText: /^Request submitted\.$|^Decision saved\.$/ });
      async function confirmed(message) {
        assert.equal(await confirmation.innerText(), message);
        assert.equal(await confirmation.isVisible(), true);
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-describedby')), await confirmation.getAttribute('id'));
      }
      const keys = page.keyboard;
      const tabTo = async locator => {
        for (let i = 0; i < 100; i++) {
          if (await locator.evaluate(el => el === document.activeElement)) return;
          await keys.press('Tab');
        }
        throw new Error('Keyboard could not reach ' + locator);
      };
      const activate = async locator => { await tabTo(locator); await submit(() => keys.press('Enter')); };
      const submit = async action => Promise.all([page.waitForNavigation(), action()]);
      await go('/');
      await activate(page.locator('a.app-card[href="/northline"]'));
      assert.match(await text(page.locator('.ops-overview')), /24[\s\S]*14[\s\S]*4[\s\S]*\$17,005.00/);
      await screenshot('northline-overview');
      const title = 'QA · Inventory scanners';
      const crates = 'QA · Storage crates';
      await activate(page.getByRole('link', { name: 'Request a purchase' }).first());
      await page.reload();
      await keys.press('Tab');
      assert.match((await focus()).text, /Skip to content/);
      await keys.press('Enter');
      assert.equal((await focus()).id, 'main-content');
      await keys.press('Tab');
      assert.equal((await focus()).name, 'text');
      await keys.type(title);
      await keys.press('Tab'); assert.equal((await focus()).name, 'team'); await keys.press('T');
      await keys.press('Tab'); assert.equal((await focus()).name, 'supplier'); await keys.type('Example Supply Co.');
      await keys.press('Tab'); assert.equal((await focus()).name, 'amount'); await keys.type('-5');
      await keys.press('Tab'); assert.match((await focus()).text, /Submit and view request/);
      const [bad] = await submit(() => keys.press('Enter'));
      assert.equal(bad.status(), 422); await waitForFocus('name', 'amount');
      assert.equal(await page.getByLabel('Purchase title').inputValue(), title);
      assert.equal(await page.getByLabel('Department').inputValue(), 'Technology');
      assert.equal(await page.getByLabel('Supplier').inputValue(), 'Example Supply Co.');
      await screenshot('northline-recovery');
      await keys.press('Control+A'); await keys.type('5000');
      await submit(() => keys.press('Enter'));
      assert.match(page.url(), /\/purchase\/[^/#]+#main-content$/);
      await waitForFocus('id', 'main-content');
      await confirmed('Request submitted.');
      await page.reload();
      assert.equal(await confirmation.count(), 0);
      await activate(page.getByRole('link', { name: 'Request a purchase' }).first());
      await tabTo(page.getByLabel('Purchase title')); await keys.type(crates);
      await keys.press('Tab'); await keys.press('F');
      await keys.press('Tab'); await keys.type('Example Supply Co.');
      await keys.press('Tab'); await keys.type('4999');
      await activate(page.getByRole('button', { name: 'Submit and view request' }));
      assert.match(await text(page.locator('.app-body')), /Status: Standard review/);
      await activate(page.getByRole('link', { name: 'Review queue', exact: true }));
      assert.equal(await page.locator('.workflow-decision-options textarea:visible').count(), 0);
      assert.equal(await page.locator('.workflow-decision-options summary:visible').count(), 24);
      await screenshot('northline-queue');
      await page.locator('select[name="spend.deadline"]').selectOption('overdue');
      await activate(page.getByRole('button', { name: 'Apply filters' }));
      assert.equal(new URL(page.url()).searchParams.get('spend.deadline'), 'overdue');
      const lateQueue = page.locator('.workflow-rows');
      assert.match(await text(lateQueue), /Rugged tablets for the night shift[\s\S]*Escalated review[\s\S]*Overdue/);
      assert.match(await text(lateQueue), /Spare barcode scanners for inbound[\s\S]*Standard review[\s\S]*Overdue/);
      assert.doesNotMatch(await text(lateQueue), /Replace two warehouse lift batteries/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await activate(page.getByRole('link', { name: 'Clear filters' }));
      assert.match(await text(lateQueue), /Replace two warehouse lift batteries/);

      const filter = page.getByRole('searchbox', { name: 'Search requests' });
      await tabTo(filter); await keys.type('QA · Inventory');
      await activate(page.getByRole('button', { name: 'Apply filters' }));
      await activate(page.getByRole('link', { name: 'Jump to first result' }));
      assert.match((await focus()).id, /^workflow-spend\./);
      await keys.press('Tab');
      assert.match((await focus()).text, /QA · Inventory scanners/);
      await keys.press('Tab'); assert.match((await focus()).label, /Approve purchase/);
      await keys.press('Space');
      assert.equal(await page.locator('.workflow-decision-options details[open]').count(), 1);
      await keys.press('Tab'); assert.equal((await focus()).name, 'decisionReason');
      await keys.type('   ');
      await keys.press('Tab'); assert.equal((await focus()).name, 'approved');
      await keys.press('Space');
      await keys.press('Tab'); assert.match((await focus()).label, /Approve purchase/);
      const [badDecision] = await submit(() => keys.press('Enter'));
      assert.equal(badDecision.status(), 422);
      assert.equal(await page.locator('.workflow-decision-options details[open]').count(), 1);
      await waitForFocus('name', 'decisionReason');
      const invalidReason = page.locator('textarea[name=decisionReason]:visible');
      assert.equal(await invalidReason.getAttribute('aria-invalid'), 'true');
      assert.equal(await page.locator('.workflow-decision-options [name=approved]:visible').isChecked(), true);
      await screenshot('northline-review-recovery');
      await keys.press('Control+A'); await keys.type('Replaces failed equipment');
      await keys.press('Tab'); await keys.press('Tab');
      await submit(() => keys.press('Enter'));
      await waitForFocus('id', 'workflow-filters-spend');
      await confirmed('Decision saved.');
      await page.getByText('No requests match these filters.').waitFor();
      await screenshot('northline-empty');
      await tabTo(filter); await keys.press('Control+A'); await keys.type('QA · Storage');
      await activate(page.getByRole('button', { name: 'Apply filters' }));
      await activate(page.getByRole('link', { name: 'Jump to first result' }));
      await tabTo(page.locator('summary[aria-label="Decline purchase · ' + crates + '"]'));
      await keys.press("Enter");
      const decline = page.locator('.workflow-decision-options details[open] form');
      await tabTo(decline.getByRole('textbox', { name: 'Why are you declining?' }));
      await keys.type('Existing stock is sufficient');
      await tabTo(decline.getByRole('checkbox')); await keys.press('Space');
      await activate(decline.getByRole('button'));
      await activate(page.getByRole('link', { name: 'Purchase register', exact: true }));
      const register = page.locator(mode === 'phone' ? '.workflow-register-cards' : '.workflow-register-table');
      assert.equal(await register.isVisible(), true);
      await screenshot('northline-register');
      await activate(register.getByRole('link', { name: title }));
      assert.match(await text(page.locator('.workflow-history')), /Approve purchase[\s\S]*Replaces failed equipment[\s\S]*Submitted/);
      assert.match(await text(page.locator('.workflow-history time').first()), /[A-Z][a-z]{2} \d{1,2}, \d{4}.*UTC/);
      await screenshot('northline-detail');
      await activate(page.getByRole('link', { name: 'Spend overview', exact: true })); assert.match(await text(page.locator('.ops-overview')), /26[\s\S]*14[\s\S]*4[\s\S]*\$22,005.00/);
      console.log(mode, 'Northline: form, keyboard focus, reasons, queue, empty state, history, totals');

      const app = '/hospital-facilities';
      const board = app + '/equipment?availability-board.q=TC-104';
      const boardControl = () => page.locator(mode === 'phone' ? '.entity-mobile-cards' : '.entity-table');
      await go(app + '/equipment');
      await page.getByLabel('Search', { exact: true }).fill('TC-104');
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      assert.equal(new URL(page.url()).searchParams.get('availability-board.q'), 'TC-104');
      assert.match(await text(boardControl()), /TC-104[\s\S]*Available/);
      assert.doesNotMatch(await text(boardControl()), /ST-217/);
      const filterDetails = page.locator('.entity-secondary-controls details');
      const filtersToggle = filterDetails.locator('summary');
      assert.equal(await filterDetails.getAttribute('open'), null);
      assert.equal(await page.getByLabel('Filter by Availability').isVisible(), false);
      if (mode === 'phone') {
        const card = await boardControl().locator('li').first().boundingBox();
        assert.ok(card && card.y >= 0 && card.y + card.height <= 844, 'first equipment card is fully visible without scrolling');
      }
      await screenshot('hospital-compact-board');
      await tabTo(filtersToggle);
      await keys.press('Space');
      assert.equal(await page.getByLabel('Filter by Availability').isVisible(), true);
      await page.getByLabel('Filter by Availability').selectOption('ready');
      await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
      assert.equal(await filterDetails.getAttribute('open'), null);
      assert.match(await filtersToggle.innerText(), /1 active/);
      assert.equal(new URL(page.url()).searchParams.get('availability-board.availability'), 'ready');
      await page.getByLabel('Search', { exact: true }).fill('TC-104');
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      assert.match(await filtersToggle.innerText(), /1 active/);
      assert.match(await text(boardControl()), /TC-104/);
      await page.getByRole('link', { name: 'Clear filters and sort', exact: true }).click();
      assert.doesNotMatch(await filtersToggle.innerText(), /active/);
      assert.equal(new URL(page.url()).searchParams.get('availability-board.q'), 'TC-104');
      assert.equal(new URL(page.url()).searchParams.has('availability-board.availability'), false);
      await go(app + '/queue');
      const fault = 'QA · Transport chair wheel binding';
      async function draft() {
        await page.getByLabel('Fault summary').fill(fault);
        await page.locator('select[name="asset"]').selectOption({ label: 'Transport chair · TC-104' });
        await page.getByLabel('Reporting unit').fill('Fixture logistics');
        await page.getByLabel('Facilities priority').selectOption('Priority');
      }
      await draft();
      await page.getByRole('button', { name: 'Submit', exact: true }).click();
      const row = () => page.locator('.workflow-rows li').filter({ hasText: fault });
      assert.match(await text(row()), /Reported/);
      await confirmed('Request submitted.');
      await draft();
      const [duplicate] = await submit(() => page.getByRole('button', { name: 'Submit', exact: true }).click());
      assert.equal(duplicate.status(), 409); await waitForFocus('name', 'asset');
      assert.equal(await confirmation.count(), 0);
      await go(board); assert.match(await text(boardControl()), /TC-104[\s\S]*On hold/);
      await boardControl().scrollIntoViewIfNeeded();
      await screenshot('hospital-board-on-hold');
      for (const status of ['Triaged', 'In repair', 'Awaiting release review']) {
        await go(app + '/queue');
        await row().getByRole('button', { name: status + ' · ' + fault, exact: true }).click();
        assert.equal(await text(row().locator('.record-state')), status);
        await go(board); assert.match(await text(boardControl()), /On hold/);
      }
      await go(app + '/queue?repairs.q=QA&repairs.state=release-review');
      const location = await row().getAttribute('id');
      await page.evaluate(id => { location.hash = id; }, location);
      // Keyboard enters the row, confirms the return, then activates its first decision.
      await keys.press('Tab'); assert.equal((await focus()).name, 'approved'); await keys.press('Space');
      await keys.press('Tab'); assert.match((await focus()).label, /Returned to service/);
      await submit(() => keys.press('Enter'));
      await waitForFocus('id', 'workflow-filters-repairs');
      await confirmed('Decision saved.');
      await page.getByText('No requests match these filters.').waitFor();
      await screenshot('hospital-release-confirmation');
      await go(board); assert.match(await text(boardControl()), /Available/);
      await boardControl().scrollIntoViewIfNeeded();
      await screenshot('hospital-board-available');
      await go(app + '/history');
      const history = page.locator(mode === 'phone' ? '.workflow-register-cards' : '.workflow-register-table');
      await history.getByRole('link', { name: fault }).click();
      assert.match(await text(page.locator('.app-body')), /Status: Returned to service[\s\S]*Transport chair · TC-104/);
      console.log(mode, 'Facilities: report, duplicate recovery, on hold, triage, repair, keyboard release, available, register');
    } finally {
      await context.close();
      if (server.exitCode === null && server.signalCode === null) {
        const done = once(server, 'exit'); server.kill(); await done;
      }
    }
  }
} finally { await browser.close(); }
