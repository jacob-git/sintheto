import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportCatalog } from '../src/catalog.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { mockCatalogPack } from '../src/packs/mock-catalog.mjs';
import { createAppServer } from '../src/server.mjs';

const cli = args => execFileSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });
test('the installed catalog supplies examples that validate on that runtime and reject a missing pack', async t => {
  const base = JSON.parse(cli(['catalog']));
  const withMock = JSON.parse(cli(['catalog', '--mock-catalog']));
  assert.equal(base.capabilities.some(cap => cap.type === 'connector-table'), false);
  assert.deepEqual(base.connectors, []);
  assert.equal(withMock.packs[0].version, '1.0.0');
  assert.deepEqual(withMock.connectors[0].operations.list.input.catalog.choices, ['equipment', 'supplies']);
  const capability = withMock.capabilities.find(cap => cap.type === 'connector-table');
  assert.ok(withMock.schema.$defs.block.oneOf.find(ref => ref.$ref === capability.schemaRef));
  assert.equal(capability.signature, 'declared');
  const registry = createBuiltinRegistry().installPack(mockCatalogPack, ['fixtures:read']);
  for (const cap of withMock.capabilities) {
    assert.ok(cap.example);
    assert.doesNotThrow(() => registry.get(cap.type).validate(cap.example, cap.type));
  }

  const root = await mkdtemp(join(tmpdir(), 'sintheto-catalog-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'generated.json');
  const blueprint = { version: withMock.definitionVersion, id: 'asset-list', title: 'Asset list', blocks: [capability.example] };
  await writeFile(file, JSON.stringify(blueprint));
  assert.match(cli(['validate', root, '--mock-catalog']), /Validated 1 app definition/);
  const missing = spawnSync(process.execPath, ['src/cli.mjs', 'validate', root], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /unsupported block type/);
  blueprint.blocks[0].input.catalog = 'not-installed';
  await writeFile(file, JSON.stringify(blueprint));
  const invalid = spawnSync(process.execPath, ['src/cli.mjs', 'validate', root, '--mock-catalog'], { encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /invalid field catalog/);
});

test('the live catalog is built from the host registry, including trusted custom registrations', async t => {
  const registry = createBuiltinRegistry().register('customer-notice', {
    validate() {}, render() { return '<p>notice</p>'; },
    catalog: { summary: 'Customer notice', schema: { type: 'object' }, example: { type: 'customer-notice' } }
  }).register('unlisted-model', { validate() {}, render() { return ''; } });
  const server = createAppServer({ directory: 'apps', dataDirectory: '/tmp/sintheto-test-no-writes', registry });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/__sintheto/catalog');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/json/);
    const live = await response.json();
    assert.deepEqual(live, exportCatalog(registry));
    assert.equal(live.capabilities.find(cap => cap.type === 'customer-notice').summary, 'Customer notice');
    assert.equal(live.capabilities.find(cap => cap.type === 'unlisted-model').signature, 'runtime-only');
  } finally { await new Promise(resolve => server.close(resolve)); }
});
