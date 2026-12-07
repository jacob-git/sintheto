import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { index } from '../src/render.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { createAppServer } from '../src/server.mjs';
import { welcomeBlueprint } from '../src/get-started.mjs';

test('homepage describes the runtime and renders usable, escaped workspace states', () => {
  const home = index({
    apps: new Map([['sample', { id: 'sample', title: 'A <reference> & data app', entities: [{}] }]]),
    errors: ['invalid.json: <bad input>']
  });
  assert.match(home, /<h1 id="home-title">Build apps from blueprints\. <em>Maintain one shared runtime\.<\/em><\/h1>/);
  assert.match(home, /<h2 id="why-sintheto">Why Sintheto<\/h2>/);
  assert.match(home, /<h3>Compose the app you need<\/h3>/);
  assert.match(home, /<h3>See and test what the app does<\/h3>/);
  assert.match(home, /<h3>Take on less code to maintain<\/h3>/);
  assert.match(home, /href="#apps">Skip to apps/);
  assert.match(home, /<h2 id="apps" tabindex="-1">Your apps<\/h2>/);
  assert.match(home, /id="how-it-works"/);
  assert.match(home, /class="primary-action" href="\/__sintheto\/get-started">Run it yourself/);
  assert.match(home, /href="\/__sintheto\/get-started\?path=embed">Embed in Node.js/);
  assert.match(home, /href="\/sample"/);
  assert.match(home, /A &lt;reference&gt; &amp; data app/);
  assert.match(home, /1 app<\/span>/);
  assert.match(home, /<summary>Skipped definitions/);
  assert.match(home, /&lt;bad input&gt;/);
  assert.doesNotMatch(home, /<script\b|https?:\/\//);
  assert.doesNotMatch(home, /Sample purchase approval workspace/);
  assert.doesNotMatch(home, /Open Studio/);
  const blueprint = home.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/)[1].replace(/<[^>]*>/g, '');
  assert.deepEqual(JSON.parse(blueprint), welcomeBlueprint);

  const empty = index({ apps: new Map(), errors: [] });
  assert.match(empty, /0 apps<\/span>/);
  assert.match(empty, /No apps yet/);
  assert.doesNotMatch(empty, /Skipped definitions/);
});

test('homepage previews the sample workspace only when the flagship is installed', () => {
  const home = index({ apps: new Map([['northline', { id: 'northline', title: 'Northline Spend Desk' }]]), errors: [] });
  assert.match(home, /href="\/northline">Explore the demo/);
  assert.match(home, /--card-accent:#4338ca/);
  assert.match(home, /<a class="app-card" href="\/northline">\s*<span class="card-title">Northline Spend Desk<\/span>/);
  assert.match(home, /<span class="card-monogram" aria-hidden="true">NS<\/span>/);
  assert.match(home, /<figcaption><span>Northline Spend Desk<\/span><span>Sample data<\/span><\/figcaption>/);
  assert.match(home, /Replace two warehouse lift batteries/);
  assert.match(home, /\$6,800/);
  assert.match(home, /@media\(prefers-color-scheme:dark\)/);
  assert.doesNotMatch(home, /<script\b|https?:\/\//);
});

test('the viewer requires an explicit, matching definition and the app read role', async t => {
  const sample = { version: 1, id: 'sample', title: 'Shared definition',
    access: { readRoles: ['reader'], writeRoles: ['reader'] }, blocks: [{ type: 'text', heading: 'Home', body: 'Sample content' }] };
  const custom = { version: 1, id: 'custom', title: 'Custom definition', blocks: sample.blocks };
  const apps = new Map([[sample.id, sample], [custom.id, custom]]);
  const server = createAppServer({ getDefinitions: () => ({ apps, errors: [] }), sharedBlueprints: [sample], storage: createMemoryStorage(),
    authenticate: req => req.headers['x-test-reader'] === 'yes' ? { id: 'reader', roles: ['reader'] } : null });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = (path, reader = true) => fetch(origin + path, { headers: reader ? { 'x-test-reader': 'yes' } : {} });
  const path = '/__sintheto/blueprints/sample';
  assert.equal((await get(path, false)).status, 404);
  assert.equal((await get(path + '/download', false)).status, 404);
  assert.equal((await get('/__sintheto/blueprints/custom/download')).status, 404);
  assert.match(await (await get('/')).text(), /class="app-blueprint" href="\/__sintheto\/blueprints\/sample"/);
  assert.deepEqual(await (await get(path + '/download')).json(), sample);
  apps.set(sample.id, { ...sample, title: 'Private replacement' });
  assert.equal((await get(path)).status, 404);
  assert.doesNotMatch(await (await get('/')).text(), /class="app-blueprint"/);
});

test('workspace homepage separates flagship walkthroughs from reference examples when both exist', () => {
  const home = index({
    apps: new Map([
      ['northline', { id: 'northline', title: 'Northline Spend Desk' }],
      ['website', { id: 'website', title: 'Team Website' }]
    ]),
    errors: []
  });
  assert.match(home, /<h3 class="directory-group">Flagship walkthroughs<\/h3>[\s\S]*Northline Spend Desk[\s\S]*<h3 class="directory-group">Reference examples<\/h3>[\s\S]*Team Website/);
});
