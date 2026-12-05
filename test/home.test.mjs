import assert from 'node:assert/strict';
import test from 'node:test';
import { index } from '../src/render.mjs';

test('homepage describes the runtime and renders usable, escaped workspace states', () => {
  const home = index({
    apps: new Map([['sample', { id: 'sample', title: 'A <reference> & data app', entities: [{}] }]]),
    errors: ['invalid.json: <bad input>']
  });
  assert.match(home, /<h1 id="home-title">The blueprint <em>is the app\.<\/em><\/h1>/);
  assert.match(home, /href="#apps">Skip to apps/);
  assert.match(home, /<h2 id="apps" tabindex="-1">Your apps<\/h2>/);
  assert.match(home, /id="how-it-works"/);
  assert.match(home, /href="\/sample"/);
  assert.match(home, /A &lt;reference&gt; &amp; data app/);
  assert.match(home, /1 app<\/span>/);
  assert.match(home, /<summary>Skipped definitions/);
  assert.match(home, /&lt;bad input&gt;/);
  assert.doesNotMatch(home, /<script\b|https?:\/\//);
  assert.doesNotMatch(home, /Sample purchase approval workspace/);
  const blueprint = home.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/)[1].replace(/<[^>]*>/g, '');
  assert.deepEqual(JSON.parse(blueprint).blocks[0], { type: 'text', heading: 'Hello.', body: 'Made with Sintheto.' });

  const empty = index({ apps: new Map(), errors: [] });
  assert.match(empty, /0 apps<\/span>/);
  assert.match(empty, /No apps yet/);
  assert.doesNotMatch(empty, /Skipped definitions/);
});

test('homepage previews the sample workspace only when the flagship is installed', () => {
  const home = index({ apps: new Map([['northline', { id: 'northline', title: 'Northline Spend Desk' }]]), errors: [] });
  assert.match(home, /href="\/northline">Open the flagship demo/);
  assert.match(home, /<a class="app-card" href="\/northline">\s*<span class="card-title">Northline Spend Desk<\/span>/);
  assert.match(home, /<figcaption><span>Northline Spend Desk<\/span><span>Sample data<\/span><\/figcaption>/);
  assert.match(home, /Replace two warehouse lift batteries/);
  assert.match(home, /\$6,800/);
});
