import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { registerTableWithModule } from '../src/capabilities/pallattu-table.mjs';
import { createAppServer } from '../src/server.mjs';

test('optional table binds live workflow rows and only loads approved local modules', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-table-test-'));
  const apps = join(directory, 'apps');
  await cp('examples/pallattu-table/apps', apps, { recursive: true });
  const registry = createBuiltinRegistry();
  const moduleText = 'export class PallattuTable {}';
  const assets = registerTableWithModule(registry, moduleText);
  const server = createAppServer({ directory: apps, dataDirectory: join(directory, 'records'), registry, assets });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;
  const action = await fetch(origin + '/requests-table/equipment', {
    method: 'POST', headers: { origin }, body: new URLSearchParams({ text: 'Camera <portable>' }), redirect: 'manual'
  });
  assert.equal(action.status, 303);
  await action.text();
  const page = await fetch(origin + '/requests-table');
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const html = await page.text();
  assert.match(html, /<td>Camera &lt;portable&gt;<\/td><td>submitted<\/td>/);
  assert.match(html, /src="\/__sintheto\/pallattu-table-client.mjs"/);
  const boot = await fetch(origin + '/__sintheto/pallattu-table-client.mjs');
  assert.match(await boot.text(), /import \{ PallattuTable \} from "\/__sintheto\/pallattu-table-0\.4\.0.mjs"/);
  const vendor = await fetch(origin + '/__sintheto/pallattu-table-0.4.0.mjs');
  assert.match(vendor.headers.get('content-type'), /^text\/javascript/);
  assert.equal(await vendor.text(), moduleText);
});
