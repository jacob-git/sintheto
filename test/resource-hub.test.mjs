import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { loadStarterBlueprint } from '../src/starter-templates.mjs';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const app = '/resource-hub';
const query = text => app + '?' + new URLSearchParams({ 'resources.q': text });

test('resource index finds a policy, supports empty recovery, and reflects edits from Studio', async t => {
  const server = createStudioServer();
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = async path => {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const post = (path, fields) => fetch(origin + path, { method: 'POST', redirect: 'manual', headers: { origin },
    body: new URLSearchParams(fields) });
  const index = html => html.split('<section id="content-index-resources"')[1].split('</section>')[0];
  assert.equal((await post(studio + '/template', { template: 'resource-hub', revision: 0 })).status, 303);
  const home = await get(app);
  assert.match(home, /--sin-accent:#1c607f/);
  assert.match(index(home), /4 pages/);
  assert.match(index(home), /href="\/resource-hub\/first-week">First week/);
  const found = index(await get(query('ÉLEVATED permissions')));
  assert.match(found, /1 page</);
  assert.match(found, /href="\/resource-hub\/access-policy">Access policy/);
  assert.match(found, /Time-box elevated permissions/);
  assert.doesNotMatch(found, /Working agreements/);
  assert.match(await get(app + '/access-policy'), /Include an end date and keep the approval in the ticket/);
  assert.match(await get(app + '/first-week'), /include your team, the repository or board name, and why you need access/);
  const absent = index(await get(query('<img src=x onerror="bad">')));
  assert.match(absent, /No matching pages/);
  assert.doesNotMatch(absent, /<img/);
  assert.match(absent, /&lt;img src=x onerror=&quot;bad&quot;&gt;/);
  assert.match(absent, /href="\/resource-hub#content-index-resources">Clear search/);
  assert.match(index(await get(query(' + '))), /No matching pages/);
  assert.match(index(await get(query('a'.repeat(140)))), /value="a{100}"/);

  const structure = studio + '/structure?section=pages';
  const revision = async () => (await get(structure)).match(/name="revision" value="([^"]+)"/)[1];
  assert.equal((await post(structure, { command: 'rename-page', revision: await revision(), page: 'access-policy',
    title: 'Project permissions' })).status, 303);
  assert.equal((await post(structure, { command: 'edit-content', revision: await revision(), block: 'access-policy.0',
    heading: 'Request only the access you need', body: 'File an Atlas access ticket with the workspace owner.' })).status, 303);
  const edited = index(await get(query('Atlas')));
  assert.match(edited, /href="\/resource-hub\/access-policy">Project permissions/);
  assert.match(edited, /Atlas access ticket/);
  assert.match(await get(app + '/access-policy'), /Atlas access ticket/);
});

test('content index rejects out-of-scope pages, duplicate IDs and pages without editorial text', async () => {
  const draft = await loadStarterBlueprint('resource-hub');
  const registry = createBuiltinRegistry();
  validate(draft, registry);
  const home = draft.pages[0];
  const index = home.blocks[1];
  index.pages = ['first-week', 'first-week'];
  assert.throws(() => validate(draft, registry), /distinct page IDs/);
  for (const key of ['home', 'not-here']) {
    index.pages = [key];
    assert.throws(() => validate(draft, registry), /regular page with a top-level content-page/);
  }
  index.pages = ['first-week'];
  const copy = { ...index };
  home.blocks.push(copy);
  assert.throws(() => validate(draft, registry), /duplicate content index ID/);
  home.blocks.pop();
  draft.pages[1].blocks = [{ type: 'text', heading: 'Raw', body: 'Not indexed' }];
  assert.throws(() => validate(draft, registry), /top-level content-page/);
});
