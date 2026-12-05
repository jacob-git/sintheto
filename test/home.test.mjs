import assert from 'node:assert/strict';
import test from 'node:test';
import { index } from '../src/render.mjs';

test('homepage describes the runtime and renders usable, escaped workspace states', () => {
  const home = index({
    apps: new Map([['sample', { id: 'sample', title: 'A <reference> & data app', entities: [{}] }]]),
    errors: ['invalid.json: <bad input>']
  });
  assert.match(home, /<h1 id="home-title">The blueprint<br>is the <em>app\.<\/em><\/h1>/);
  assert.match(home, /href="#apps">Skip to apps/);
  assert.match(home, /id="apps"/);
  assert.match(home, /id="how-it-works"/);
  assert.match(home, /href="\/sample"/);
  assert.match(home, /A &lt;reference&gt; &amp; data app/);
  assert.match(home, /1 app<\/span>/);
  assert.match(home, /<summary>Skipped definitions/);
  assert.match(home, /&lt;bad input&gt;/);
  assert.doesNotMatch(home, /<script\b|https?:\/\//);
  const blueprint = home.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/)[1].replace(/<[^>]*>/g, '');
  assert.deepEqual(JSON.parse(blueprint).blocks[0], { type: 'text', heading: 'Hello.', body: 'Made with Sintheto.' });

  const empty = index({ apps: new Map(), errors: [] });
  assert.match(empty, /0 apps<\/span>/);
  assert.match(empty, /No apps yet/);
  assert.doesNotMatch(empty, /Skipped definitions/);
});
