import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { registerFormsWithModule } from '../src/capabilities/pallattu-forms.mjs';
import { exportCatalog } from '../src/catalog.mjs';
import { loadApps } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';

test('optional forms enhances entity forms, serves approved local modules, and saves records via POST', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-forms-test-'));
  const apps = join(directory, 'apps');
  await cp('examples/pallattu-forms/apps', apps, { recursive: true });
  const registry = createBuiltinRegistry();
  assert.equal(exportCatalog(registry).capabilities.some(item => item.type === 'pallattu-form'), false);

  const moduleText = 'export class PallattuForm {}';
  const assets = registerFormsWithModule(registry, moduleText);
  assert.equal(exportCatalog(registry).capabilities.some(item => item.type === 'pallattu-form'), true);

  const server = createAppServer({ directory: apps, dataDirectory: join(directory, 'records'), registry, assets });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;

  const page = await fetch(origin + '/inventory-form');
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const html = await page.text();
  assert.match(html, /data-sintheto-form="/);
  assert.match(html, /data-form-fallback/);
  assert.match(html, /src="\/__sintheto\/pallattu-forms-client.mjs"/);

  const boot = await fetch(origin + '/__sintheto/pallattu-forms-client.mjs');
  assert.match(await boot.text(), /import \{ PallattuForm \} from "\/__sintheto\/pallattu-forms-1\.4\.0.mjs"/);
  const vendor = await fetch(origin + '/__sintheto/pallattu-forms-1.4.0.mjs');
  assert.match(vendor.headers.get('content-type'), /^text\/javascript/);
  assert.equal(await vendor.text(), moduleText);

  const submit = await fetch(origin + '/inventory-form/add-item', {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({ name: 'Oscilloscope', cost: '249.5', active: 'true' }),
    redirect: 'manual'
  });
  assert.equal(submit.status, 303);
  await submit.text();

  const updated = await (await fetch(origin + '/inventory-form')).text();
  assert.match(updated, /Oscilloscope/);
  assert.match(updated, /\$249\.50/);
});

test('pallattu-form rejects missing required entity reference and unsupported pack version', async t => {
  const registry = createBuiltinRegistry();
  assert.throws(() => registerFormsWithModule(registry, 'export {}', { version: '9.9.9' }), /Unsupported @pallattu\/forms version/);
  registerFormsWithModule(registry, 'export class PallattuForm {}');

  const directory = await mkdtemp(join(tmpdir(), 'sintheto-forms-invalid-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'broken.json'), JSON.stringify({
    version: 1,
    id: 'broken-form',
    title: 'Broken form',
    blocks: [{ type: 'pallattu-form', id: 'add', heading: 'Add', entity: 'missing' }]
  }));
  const loaded = await loadApps(directory, registry);
  assert.equal(loaded.apps.size, 0);
  assert.match(loaded.errors[0], /entity must be declared in this app/);
});
