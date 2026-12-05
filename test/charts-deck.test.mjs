import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { registerChartWithModule } from '../src/capabilities/pallattu-chart.mjs';
import { registerDeckWithAssets } from '../src/capabilities/pallattu-deck.mjs';
import { loadApps } from '../src/definition.mjs';
import { createAppServer } from '../src/server.mjs';

function payload(html, kind) {
  const raw = html.match(new RegExp('data-sintheto-' + kind + '="([^"]+)"'))[1];
  return JSON.parse(raw.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#39;', "'").replaceAll('&amp;', '&'));
}

test('optional charts and dashboards serve local modules and only receive approved aggregates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-chart-deck-'));
  const apps = join(directory, 'apps');
  await cp('examples/pallattu-charts/apps', apps, { recursive: true });
  await cp('examples/pallattu-deck/apps', apps, { recursive: true });
  const invalid = JSON.parse(await readFile(join(apps, 'overview.json'), 'utf8'));
  invalid.id = 'not-approved';
  invalid.blocks[1].datasets[0].workflow = 'unregistered';
  await writeFile(join(apps, 'invalid.json'), JSON.stringify(invalid));
  assert.equal((await loadApps(apps, createBuiltinRegistry())).apps.size, 0);

  const registry = createBuiltinRegistry();
  const vendor = 'export class PallattuChart {}';
  const modules = new Map(['data', 'layout', 'charts', 'table', 'deck'].map(name => [name, '// ' + name + ' module']));
  const assets = new Map([
    ...registerChartWithModule(registry, vendor),
    ...registerDeckWithAssets(registry, modules, '/* theme */')
  ]);
  const defs = await loadApps(apps, registry);
  assert.equal(defs.apps.size, 2);
  assert.match(defs.errors[0], /datasets must refer to workflows in this app/);
  const server = createAppServer({ directory: apps, dataDirectory: join(directory, 'data'), registry, assets });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const path of ['/status-chart', '/operations-overview']) {
    const sent = await fetch(origin + path + '/requests', {
      method: 'POST', headers: { origin }, body: new URLSearchParams({ text: 'Sample record not exposed in the chart dataset' }), redirect: 'manual'
    });
    assert.equal(sent.status, 303);
    await sent.text();
  }
  const chartPage = await fetch(origin + '/status-chart');
  const chart = payload(await chartPage.text(), 'chart');
  const counts = [{ state: 'Waiting', count: 1 }, { state: 'Complete', count: 0 }];
  assert.deepEqual(chart.data, counts);

  const deckPage = await fetch(origin + '/operations-overview');
  assert.match(deckPage.headers.get('content-security-policy'), /style-src 'self' 'unsafe-inline'/);
  const deck = payload(await deckPage.text(), 'deck');
  assert.deepEqual(deck.datasets, [{ id: 'request-counts', rows: counts }]);
  assert.deepEqual(deck.config.widgets.map(widget => widget.type), ['chart', 'table']);
  assert.equal(deck.config.widgets[1].options.editable, false);
  const client = await (await fetch(origin + '/__sintheto/pallattu-deck-client.mjs')).text();
  assert.match(client, /mode: "view"/);
  assert.match(client, /allowEdit: false/);
  assert.match(client, /showToolbar: false/);
  assert.match(client, /pallattu-deck-data-0\.4\.0\.mjs/);
  const css = await fetch(origin + '/__sintheto/pallattu-deck-0.4.0.css');
  assert.match(css.headers.get('content-type'), /^text\/css/);
  assert.equal(await css.text(), '/* theme */');
  assert.equal(await (await fetch(origin + '/__sintheto/pallattu-charts-0.4.0.mjs')).text(), vendor);
});
