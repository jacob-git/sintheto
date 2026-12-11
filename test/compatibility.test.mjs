import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { registerChartWithModule } from '../src/capabilities/pallattu-chart.mjs';
import { registerDeckWithAssets } from '../src/capabilities/pallattu-deck.mjs';
import { registerFormsWithModule } from '../src/capabilities/pallattu-forms.mjs';
import { registerTableWithModule } from '../src/capabilities/pallattu-table.mjs';
import { compatibilityMatrix, diagnoseCompatibility } from '../src/compatibility.mjs';
import { loadApps } from '../src/definition.mjs';
import { mockCatalogPack } from '../src/packs/mock-catalog.mjs';
import { createAppServer } from '../src/server.mjs';

test('compatibility diagnostics report exact installed combinations and clear missing/mismatch fallbacks', () => {
  const emptyRegistry = createBuiltinRegistry();
  const missingReport = diagnoseCompatibility({
    registry: emptyRegistry,
    requirements: {
      packs: [{ id: '@pallattu/table', version: '0.5.0' }, { id: 'mock-catalog', version: '1.0.0' }],
      capabilities: [{ type: 'table', version: '0.5.0' }],
      connectors: [{ name: 'demo-catalog', operations: ['list', 'sync'] }]
    }
  });
  assert.equal(missingReport.ok, false);
  assert.deepEqual(
    missingReport.issues.map(issue => issue.code),
    ['missing-pack', 'missing-pack', 'missing-capability', 'missing-connector']
  );
  assert.ok(missingReport.issues.every(issue => issue.fallback && issue.message));

  const configuredRegistry = createBuiltinRegistry().installPack(mockCatalogPack, ['fixtures:read']);
  registerTableWithModule(configuredRegistry, 'export class PallattuTable {}', { version: '0.5.0' });
  registerChartWithModule(configuredRegistry, 'export class PallattuChart {}', { version: '0.5.0' });
  const modules = new Map(['data', 'layout', 'charts', 'table', 'deck'].map(name => [name, '// ' + name]));
  registerDeckWithAssets(configuredRegistry, modules, '/* deck */', { version: '0.5.0' });
  registerFormsWithModule(configuredRegistry, 'export class PallattuForm {}', { version: '1.4.0' });

  const matched = diagnoseCompatibility({
    registry: configuredRegistry,
    requirements: {
      packs: [
        { id: 'mock-catalog', version: '1.0.0' },
        { id: '@pallattu/table', version: '0.5.0' },
        { id: '@pallattu/charts', version: '0.5.0' },
        { id: '@pallattu/deck', version: '0.5.0' },
        { id: '@pallattu/forms', version: '1.4.0' }
      ],
      capabilities: [
        { type: 'table', version: '0.5.0' },
        { type: 'chart', version: '0.5.0' },
        { type: 'dashboard', version: '0.5.0' },
        { type: 'pallattu-form', version: '1.4.0' }
      ],
      connectors: [{ name: 'demo-catalog', operations: ['list'] }]
    }
  });
  assert.equal(matched.ok, true);
  assert.equal(matched.issues.length, 0);

  const mismatch = diagnoseCompatibility({
    registry: configuredRegistry,
    requirements: {
      packs: [{ id: '@pallattu/table', version: '0.4.0' }],
      connectors: [{ name: 'demo-catalog', operations: ['list', 'unknown-op'] }]
    }
  });
  assert.equal(mismatch.ok, false);
  assert.deepEqual(mismatch.issues.map(issue => issue.code), ['version-mismatch', 'missing-operation']);
  assert.equal(compatibilityMatrix.packs['@pallattu/table'].supportedVersions.includes('0.5.0'), true);
});

const pallattuRoot = resolve('../pallattu-deck/packages');
const hasRealPallattu = existsSync(join(pallattuRoot, 'deck', 'dist', 'index.umd.cjs')) &&
  existsSync(join(pallattuRoot, 'table', 'dist', 'index.es.js')) &&
  existsSync(join(pallattuRoot, 'charts', 'dist', 'index.es.js'));
const hasRealForms = existsSync(join(pallattuRoot, 'forms', 'dist', 'index.es.js'));

test('real local @pallattu/forms@1.4.0 package validates and serves genuine bundle', { skip: !hasRealForms }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sintheto-pallattu-forms-'));
  const appsDir = join(dir, 'apps');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp('examples/pallattu-forms/apps', appsDir, { recursive: true });

  const registry = createBuiltinRegistry();
  const formsEsm = readFileSync(join(pallattuRoot, 'forms', 'dist', 'index.es.js'));
  const assets = registerFormsWithModule(registry, formsEsm, { version: '1.4.0' });
  const compat = diagnoseCompatibility({
    registry,
    requirements: {
      packs: [{ id: '@pallattu/forms', version: '1.4.0' }],
      capabilities: [{ type: 'pallattu-form', version: '1.4.0' }]
    }
  });
  assert.equal(compat.ok, true);

  const loaded = await loadApps(appsDir, registry);
  assert.equal(loaded.errors.length, 0);
  const server = createAppServer({ directory: appsDir, dataDirectory: join(dir, 'data'), registry, assets });
  t.after(async () => {
    if (server.listening) await new Promise(resolveServer => server.close(resolveServer));
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;

  const formsAsset = await fetch(origin + '/__sintheto/pallattu-forms-1.4.0.mjs');
  assert.equal(formsAsset.status, 200);
  assert.ok((await formsAsset.text()).length > 10_000);
});

test('real local @pallattu/{table,charts,deck}@0.5.0 packages validate and serve genuine bundles', { skip: !hasRealPallattu }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sintheto-pallattu-050-'));
  const appsDir = join(dir, 'apps');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp('examples/pallattu-table/apps', appsDir, { recursive: true });
  await cp('examples/pallattu-charts/apps', appsDir, { recursive: true });
  await cp('examples/pallattu-deck/apps', appsDir, { recursive: true });

  const registry = createBuiltinRegistry();
  const tableEsm = readFileSync(join(pallattuRoot, 'table', 'dist', 'index.es.js'));
  const chartsEsm = readFileSync(join(pallattuRoot, 'charts', 'dist', 'index.es.js'));
  const modules = new Map(['data', 'layout', 'charts', 'table', 'deck'].map(name => [
    name,
    readFileSync(join(pallattuRoot, name, 'dist', 'index.umd.cjs'))
  ]));
  const deckCss = readFileSync(join(pallattuRoot, 'deck', 'dist', 'pallattu-deck.css'));

  const assets = new Map([
    ...registerTableWithModule(registry, tableEsm, { version: '0.5.0' }),
    ...registerChartWithModule(registry, chartsEsm, { version: '0.5.0' }),
    ...registerDeckWithAssets(registry, modules, deckCss, { version: '0.5.0' })
  ]);

  const compat = diagnoseCompatibility({
    registry,
    requirements: {
      packs: [
        { id: '@pallattu/table', version: '0.5.0' },
        { id: '@pallattu/charts', version: '0.5.0' },
        { id: '@pallattu/deck', version: '0.5.0' }
      ],
      capabilities: [
        { type: 'table', version: '0.5.0' },
        { type: 'chart', version: '0.5.0' },
        { type: 'dashboard', version: '0.5.0' }
      ]
    }
  });
  assert.equal(compat.ok, true);

  const loaded = await loadApps(appsDir, registry);
  assert.equal(loaded.errors.length, 0);
  assert.equal(loaded.apps.size, 3);

  const server = createAppServer({ directory: appsDir, dataDirectory: join(dir, 'data'), registry, assets });
  t.after(async () => {
    if (server.listening) await new Promise(resolveServer => server.close(resolveServer));
  });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;

  const tableAsset = await fetch(origin + '/__sintheto/pallattu-table-0.5.0.mjs');
  assert.equal(tableAsset.status, 200);
  assert.ok((await tableAsset.text()).length > 10_000);

  const chartAsset = await fetch(origin + '/__sintheto/pallattu-charts-0.5.0.mjs');
  assert.equal(chartAsset.status, 200);
  assert.ok((await chartAsset.text()).length > 10_000);

  const deckBoot = await fetch(origin + '/__sintheto/pallattu-deck-client.mjs');
  assert.equal(deckBoot.status, 200);
  assert.match(await deckBoot.text(), /pallattu-deck-0\.5\.0\.css/);

  const overviewPage = await fetch(origin + '/operations-overview');
  assert.equal(overviewPage.status, 200);
  const overviewHtml = await overviewPage.text();
  assert.match(overviewHtml, /data-sintheto-deck/);
  assert.match(overviewHtml, /\/__sintheto\/pallattu-deck-client\.mjs/);
});
