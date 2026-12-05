import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { loadApps } from '../src/definition.mjs';
import { mockCatalogPack } from '../src/packs/mock-catalog.mjs';
import { createAppServer } from '../src/server.mjs';

test('host grants a pinned pack access and two definitions reuse one connector', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-packs-'));
  const directory = join(root, 'apps');
  await cp('examples/mock-catalog/apps', directory, { recursive: true });
  const invalid = JSON.parse(await readFile(join(directory, 'equipment.json'), 'utf8'));
  invalid.id = 'invalid-catalog';
  invalid.blocks[0].input.catalog = 'unknown';
  await writeFile(join(directory, 'invalid.json'), JSON.stringify(invalid));

  const registry = createBuiltinRegistry();
  assert.throws(() => registry.installPack(mockCatalogPack), /Permission not granted.*fixtures:read/);
  assert.equal(registry.get('connector-table'), undefined);
  assert.equal(registry.getConnector('demo-catalog'), undefined);
  assert.equal((await loadApps(directory, registry)).apps.size, 0);

  registry.installPack(mockCatalogPack, ['fixtures:read']);
  assert.deepEqual(registry.installedPacks(), [{ id: 'mock-catalog', version: '1.0.0', permissions: ['fixtures:read'] }]);
  assert.throws(() => registry.installPack(mockCatalogPack, ['fixtures:read']), /already installed/);
  const checked = await loadApps(directory, registry);
  assert.equal(checked.apps.size, 2);
  assert.match(checked.errors[0], /input: invalid field catalog/);

  const server = createAppServer({ directory, dataDirectory: join(root, 'data'), registry });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  const url = 'http://127.0.0.1:' + server.address().port;
  const equipment = await fetch(url + '/equipment-catalog');
  assert.equal(equipment.status, 200);
  assert.match(await equipment.text(), /<td>Projector<\/td><td>4<\/td><td>true<\/td>/);
  const supplies = await fetch(url + '/supplies-catalog');
  assert.equal(supplies.status, 200);
  const supplyHtml = await supplies.text();
  assert.match(supplyHtml, /<td>Notebooks<\/td><td>true<\/td>/);
  assert.doesNotMatch(supplyHtml, /<th scope="col">units<\/th>/);
});

test('bad connector output is not rendered and is reported as an unavailable data source', () => {
  const registry = createBuiltinRegistry();
  const connector = mockCatalogPack.connectors['demo-catalog'];
  const list = connector.operations.list;
  const brokenPack = { ...mockCatalogPack, connectors: { 'demo-catalog': {
    ...connector, operations: { list: { ...list, run: () => [{ item: 'Item', units: 'wrong', available: true }] } }
  } } };
  registry.installPack(brokenPack, ['fixtures:read']);
  const html = registry.get('connector-table').render({
    type: 'connector-table', connector: 'demo-catalog', operation: 'list',
    heading: 'Example', columns: ['item'], input: { catalog: 'equipment' }
  }, { registry });
  assert.match(html, /Catalog data is unavailable/);
  assert.doesNotMatch(html, /<td>Item/);
});
