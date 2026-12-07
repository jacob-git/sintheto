import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import themeSpecs from '../examples/flagship-themes.json' with { type: 'json' };
import { createStudioServer } from '../src/studio.mjs';

import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';

test('workflow metric links must target their own filterable queue', async () => {
  const app = JSON.parse(await readFile(new URL('../apps/northline.json', import.meta.url), 'utf8'));
  const registry = createBuiltinRegistry();
  const good = validate(app, registry);
  assert.equal(good.pages[0].blocks[0].metrics[0].queue, 'requests');
  for (const page of ['home', 'register', 'purchase', 'missing']) {
    const candidate = structuredClone(app);
    candidate.pages[0].blocks[0].metrics[0].queue = page;
    assert.throws(() => validate(candidate, registry), /metric queue must contain its source workflow/);
  }
  const candidate = structuredClone(app);
  const queue = candidate.pages.find(page => page.id === 'requests').blocks.find(block => block.type === 'workflow');
  delete queue.queuePriority;
  queue.queueFilters = false;
  assert.throws(() => validate(candidate, registry), /with filters enabled/);
});

const studio = '/__sintheto/studio';

test('Studio starter previews render all bundled starters without changing the active draft or revision', async t => {
  const server = createStudioServer();
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = async (path, status = 200) => {
    const response = await fetch(origin + path);
    assert.equal(response.status, status, path);
    return { html: await response.text(), csp: response.headers.get('content-security-policy') };
  };
  const post = (path, fields) => fetch(origin + path, {
    method: 'POST', headers: { origin }, redirect: 'manual', body: new URLSearchParams(fields)
  });
  const revision = html => html.match(/name="revision" value="([^"]+)"/)[1];
  const initial = (await get(studio)).html;
  assert.equal((await post(studio + '/template', { revision: revision(initial), template: 'resource-hub' })).status, 303);
  const before = (await get(studio + '/export')).html;
  const gallery = (await get(studio)).html;
  const featured = gallery.split('<h3>Featured walkthroughs</h3>')[1]?.split('<h3>More templates</h3>')[0];
  const more = gallery.split('<h3>More templates</h3>')[1];
  assert.equal([...featured.matchAll(/class="starter"/g)].length, 4);
  assert.equal([...more.matchAll(/class="starter"/g)].length, 4);
  assert.match(featured, /For:<\/strong> Internal support teams/);
  assert.match(more, /For:<\/strong> Service coordinators and volunteers/);
  assert.match(more, /For:<\/strong> Team leads and onboarding owners/);
  const links = [...gallery.matchAll(/href="([^"]+\/starters\/[^"]+)" aria-label="Preview /g)].map(match => match[1]);
  assert.equal(links.length, 8);
  const accents = new Set();
  for (const link of links) {
    const { html, csp } = await get(link);
    assert.match(csp, /frame-src 'self'/);
    const version = link.endsWith('/purchase-approvals') ? '1.2.0' : link.endsWith('/hospital-facilities') ? '1.1.0' : '1.0.0';
    assert.ok(html.includes('VERSION ' + version));
    assert.match(html, /Release notes/);
    assert.match(html, /No external connectors required/);
    assert.match(html, /replaces the open draft/);
    const frame = html.match(/<iframe [^>]*sandbox="" src="([^"]+)"/)[1];
    const view = await get(frame);
    assert.match(view.csp, /form-action 'none'/);
    assert.match(view.html, /Draft preview/);
    const appId = frame.split('/').at(-1);
    const { accent, navigationSurface } = themeSpecs[appId].tokens;
    assert.ok(view.html.includes('--sin-accent:' + accent));
    assert.ok(view.html.includes('--sin-navigation-surface:' + navigationSurface));
    accents.add(accent);

    const screens = [...html.matchAll(/target="starter-screen" href="([^"]+)"/g)].map(m => m[1]);
    for (const screen of screens) await get(screen);
  }
  assert.equal(accents.size, 8);
  const { html: overview } = await get(studio + '/starter-view/purchase-approvals/northline');
  const grouped = overview.match(/href="([^"]+)" aria-label="View records: Awaiting a decision"/)[1];
  assert.match((await get(grouped)).html, /14 matching requests/);
  const register = await get(studio + '/starter-view/purchase-approvals/northline/register');
  const detail = register.html.match(/href="([^"]*\/starter-view\/purchase-approvals\/northline\/[^/"]+\/[^/"]+)"/)[1];
  await get(detail);
  await get(studio + '/starter-view/purchase-approvals/northline/not-a-page', 404);
  await get(studio + '/starter-view/purchase-approvals/resource-hub', 404);
  assert.equal((await post(detail, { text: 'Must not be recorded' })).status, 404);
  assert.equal((await get(studio + '/export')).html, before);
  assert.equal(revision((await get(studio)).html), revision(gallery));
});
