import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [output, driver, mode = 'desktop'] = process.argv.slice(2);
assert.ok(output && driver && ['desktop', 'phone'].includes(mode),
  'Usage: node scripts/check-keyboard-locales-browser.mjs <screenshots> <browser-packages-dir> [desktop|phone]');
const requireDriver = createRequire(resolve(driver, 'package.json'));
const { chromium } = requireDriver('playwright');
const { default: chrome } = await import(requireDriver.resolve('@sparticuz/chromium'));
const desktop = { width: 1280, height: 720 };
const phone = { width: 390, height: 844 };
const directory = await mkdtemp(join(tmpdir(), 'sintheto-keyboard-locales-'));
const cli = new URL('../src/cli.mjs', import.meta.url).pathname;
const apps = new URL('../apps/', import.meta.url).pathname;
const server = spawn(process.execPath, [cli, 'serve', apps, '--data-dir', directory, '--port', '0',
  ...(mode === 'phone' ? ['--theme', 'midnight'] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });

let browser;
try {
  const origin = await new Promise((resolve, reject) => {
    let stdout = '';
    const timer = setTimeout(() => reject(new Error('Sample workspace did not start.')), 5000);
    server.once('error', reject);
    server.once('exit', () => reject(new Error('Sample workspace stopped.')));
    server.stdout.on('data', data => {
      stdout += data;
      const link = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (link) { clearTimeout(timer); resolve(link); }
    });
  });
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({ executablePath: await chrome.executablePath(), args: chrome.args });
  const viewport = mode === 'phone' ? phone : desktop;
  const page = await browser.newPage({ viewport, isMobile: mode === 'phone', hasTouch: mode === 'phone', locale: 'es-MX' });
  page.setDefaultTimeout(5000);
  const keys = page.keyboard;
  const tabTo = async locator => {
    for (let i = 0; i < 32; i++) {
      if (await locator.evaluate(el => el === document.activeElement)) return;
      await keys.press('Tab');
    }
    throw new Error('Keyboard could not reach ' + locator);
  };
  const submit = async locator => {
    await tabTo(locator);
    const done = page.waitForNavigation();
    await keys.press('Enter');
    return done;
  };
  const screenshot = async name => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name + ' overflows');
    await page.screenshot({ path: join(output, mode + '-' + name + '.png') });
  };
  const response = await page.goto(origin + '/volunteers');
  assert.equal(response.headers()['content-language'], 'es');
  assert.equal(await page.locator('html').getAttribute('lang'), 'es');
  await keys.press('Tab');
  const skip = page.getByRole('link', { name: 'Ir al contenido', exact: true });
  assert.equal(await skip.evaluate(el => el === document.activeElement), true);
  assert.equal(await skip.evaluate(el => el.matches(':focus-visible')), true);
  await keys.press('Enter');
  const heading = page.getByRole('heading', { name: 'Inscripciones de voluntariado', exact: true });
  assert.equal(await heading.evaluate(el => el === document.activeElement), true);
  await page.getByText('Aún no hay inscripciones.', { exact: true }).waitFor();
  const name = page.getByRole('textbox', { name: 'Nombre y tarea', exact: true });
  await keys.press('Tab');
  assert.equal(await name.evaluate(el => el === document.activeElement), true);
  await keys.type('   ');
  const send = page.getByRole('button', { name: 'Enviar', exact: true });
  const invalid = await submit(send);
  assert.equal(invalid.status(), 422);
  assert.equal(invalid.headers()['content-language'], 'es');
  await page.waitForFunction(() => document.activeElement?.name === 'text');
  assert.equal(await name.getAttribute('aria-invalid'), 'true');
  const error = await name.getAttribute('aria-describedby');
  assert.equal(await page.locator('#' + error).textContent(), 'Escribe entre 1 y 200 caracteres.');
  await screenshot('spanish-input-recovery');
  await keys.press('Control+A');
  await keys.insertText('Lucía · Preparar el comedor comunitario');
  await submit(send);
  const row = page.locator('.workflow-rows li').filter({ hasText: 'Preparar el comedor comunitario' });
  const rowId = await row.getAttribute('id');
  assert.equal(await row.evaluate(el => el === document.activeElement), true);
  assert.match(await row.innerText(), /Lucía[\s\S]*En lista de espera/);
  assert.equal(await row.getByRole('status').textContent(), 'Solicitud enviada.');
  await submit(row.getByRole('button', { name: /^Confirmada · Lucía/ }));
  assert.equal(await row.getAttribute('id'), rowId);
  assert.equal(await row.evaluate(el => el === document.activeElement), true);
  assert.equal(await row.locator('.record-state').textContent(), 'Confirmada');
  assert.equal(await row.getByRole('status').textContent(), 'Decisión guardada.');
  await submit(row.getByRole('button', { name: /^Llegada registrada · Lucía/ }));
  assert.equal(await row.locator('.record-state').textContent(), 'Llegada registrada');
  await screenshot('spanish-checked-in');
  const englishPage = await browser.newPage({ viewport, locale: 'en-US' });
  const english = await englishPage.goto(origin + '/volunteers');
  assert.equal(english.headers()['content-language'], 'en');
  const sameRow = englishPage.locator('.workflow-rows li').filter({ hasText: 'Preparar el comedor comunitario' });
  assert.equal(await sameRow.getAttribute('id'), rowId);
  assert.equal(await sameRow.locator('.record-state').textContent(), 'Checked in');
  console.log(browser.version(), mode, 'keyboard recovery, signup, confirmation, check-in, and shared English state');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  await rm(directory, { recursive: true, force: true });
}
