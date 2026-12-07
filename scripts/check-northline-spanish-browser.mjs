import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [output, driver, mode = 'desktop'] = process.argv.slice(2);
assert.ok(output && driver && ['desktop', 'phone'].includes(mode),
  'Usage: node scripts/check-northline-spanish-browser.mjs <screenshots> <browser-packages-dir> [desktop|phone]');
const require = createRequire(resolve(driver, 'package.json'));
const { chromium } = require('playwright');
const { default: chrome } = await import(require.resolve('@sparticuz/chromium'));
const phone = mode === 'phone';
const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 720 };
const server = spawn(process.execPath, [new URL('../src/cli.mjs', import.meta.url).pathname, 'showcase', '--port', '0'],
  { stdio: ['ignore', 'pipe', 'inherit'] });
let browser;
try {
  const timer = AbortSignal.timeout(5000);
  const origin = await new Promise((resolve, reject) => {
    let stdout = '';
    timer.addEventListener('abort', () => reject(Error('Showcase startup timed out.')), { once: true });
    server.once('error', reject);
    server.once('exit', () => reject(Error('Showcase stopped.')));
    server.stdout.on('data', data => {
      stdout += data;
      const match = stdout.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (match) resolve(match);
    });
  });
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({ executablePath: await chrome.executablePath(), args: chrome.args });
  const page = await browser.newPage({ locale: 'es-MX', viewport, isMobile: phone, hasTouch: phone });
  page.setDefaultTimeout(4000);
  const shoot = async name => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name + ' overflows');
    await page.screenshot({ path: join(output, mode + '-' + name + '.png') });
  };
  const submitWithKeyboard = async button => {
    await button.focus();
    const [response] = await Promise.all([page.waitForNavigation(), page.keyboard.press('Enter')]);
    return response;
  };
  const nav = name => page.getByRole('navigation', { name: 'Aplicación' }).getByRole('link', { name, exact: true });
  const title = 'QA · Lector de códigos de barras para el almacén de recepción y control de inventario';
  const reason = 'Reemplaza un equipo que no funciona.';
  const spanishNumber = new Intl.NumberFormat('es').format(25000.75);
  const englishNumber = new Intl.NumberFormat('en').format(25000.75);
  const home = await page.goto(origin + '/northline');
  assert.equal(home.headers()['content-language'], 'es');
  assert.equal(await page.locator('html').getAttribute('lang'), 'es');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Ir al contenido');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
  assert.equal(await page.locator('.ops-overview').getByRole('link', { name: 'Ver registros: Pendientes de decisión' }).count(), 1);
  await shoot('northline-overview-es');

  await nav('Solicitar una compra').click();
  await page.getByLabel('Título de la compra').fill(title);
  const department = page.getByLabel('Departamento');
  await department.selectOption({ label: 'Tecnología' });
  assert.equal(await department.inputValue(), 'Technology');
  await page.getByLabel('Proveedor').fill('Proveedor de prueba');
  const amount = page.getByLabel('Costo estimado (USD)');
  await amount.fill('-5');
  const send = page.getByRole('button', { name: 'Enviar y ver la solicitud' });
  assert.equal((await submitWithKeyboard(send)).status(), 422);
  await page.waitForFunction(() => document.activeElement?.name === 'amount');
  const feedback = await amount.getAttribute('aria-describedby');
  assert.equal(await page.locator('[id="' + feedback + '"]').innerText(), 'El costo estimado debe ser mayor que 0 USD.');
  assert.equal(await department.inputValue(), 'Technology');
  await shoot('northline-recovery-es');
  await amount.fill('25000.75');
  await submitWithKeyboard(send);
  assert.equal(await page.getByRole('status').innerText(), 'Solicitud enviada.');
  const detail = new URL(page.url()).pathname;
  assert.match(detail, /^\/northline\/purchase\/[0-9a-f-]+$/);
  assert.match(await page.locator('main').innerText(), /Estado: Revisión prioritaria/);
  assert.ok((await page.locator('.record-facts').innerText()).includes(spanishNumber));
  const localizedDue = await page.locator('.record-facts time').innerText();
  const due = await page.locator('.record-facts time').getAttribute('datetime');
  await shoot('northline-purchase-es');

  await nav('Cola de revisión').click();
  await page.getByRole('searchbox', { name: 'Buscar solicitudes' }).fill('QA');
  await page.getByRole('button', { name: 'Aplicar filtros' }).click();
  const row = page.locator('.workflow-rows li').filter({ hasText: title });
  await row.locator('summary').filter({ hasText: /^Aprobar la compra$/ }).click();
  await row.getByRole('textbox', { name: '¿Por qué aprueba la compra?' }).fill(reason);
  await row.getByRole('checkbox').check();
  await submitWithKeyboard(row.getByRole('button', { name: /^Aprobar la compra/ }));
  assert.equal(await page.getByRole('status').innerText(), 'Decisión guardada.');
  await page.getByText('Ninguna solicitud coincide con estos filtros.', { exact: true }).waitFor();
  await shoot('northline-decision-es');

  await nav('Registro de compras').click();
  const register = page.locator(phone ? '.workflow-register-cards' : '.workflow-register-table');
  await register.getByRole('link', { name: title }).click();
  assert.ok((await page.locator('.workflow-history').innerText()).includes(reason));
  assert.match(await page.locator('main').innerText(), /Estado: Aprobada/);
  const english = await browser.newPage({ locale: 'en-US', viewport });
  const englishDetail = await english.goto(origin + detail);
  assert.equal(englishDetail.headers()['content-language'], 'en');
  assert.equal(new URL(english.url()).pathname, detail);
  assert.match(await english.locator('main').innerText(), /Status: Approved/);
  assert.ok((await english.locator('.record-facts').innerText()).includes(englishNumber));
  const englishDue = english.locator('.record-facts time');
  assert.equal(await englishDue.getAttribute('datetime'), due);
  assert.notEqual(await englishDue.innerText(), localizedDue);
  assert.ok((await english.locator('.workflow-history').innerText()).includes(reason));
  console.log(browser.version(), mode, 'Spanish validation, escalation, approval, and register; same record, amount and date in English');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
}
