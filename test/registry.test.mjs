import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { esc } from '../src/render.mjs';
import { createAppServer } from '../src/server.mjs';
import { shape, text } from '../src/validation.mjs';

const notice = {
  validate(block, at) {
    shape(block, ['type', 'message'], at);
    text(block.message, at + '.message');
  },
  render(block) { return '<aside>' + esc(block.message) + '</aside>'; }
};

test('a host registers new capabilities without changing the loader, renderer, or router', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-registry-'));
  const directory = join(root, 'apps');
  await mkdir(directory);
  const registry = createBuiltinRegistry().register('notice', notice).register('counter', {
    validate(block, at) { shape(block, ['type', 'id'], at); },
    render(block, { readRecords }) {
      return '<p>Clicks: ' + (readRecords(block.id)[0]?.count ?? 0) + '</p>';
    },
    action(block, { segments, readRecords, saveRecords }) {
      if (segments.length !== 0) return { status: 404, message: 'Route not found.' };
      saveRecords([{ count: (readRecords()[0]?.count ?? 0) + 1 }]);
    }
  });
  const server = createAppServer({ directory, dataDirectory: join(root, 'data'), registry });
  t.after(async () => {
    if (server.listening) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    await rm(root, { recursive: true, force: true });
  });
  await writeFile(join(directory, 'example.json'), JSON.stringify({
    version: 1, id: 'example', title: 'Example',
    blocks: [{ type: 'notice', message: 'Heads up <team>' }, { type: 'counter', id: 'clicks' }]
  }));
  await writeFile(join(directory, 'invalid.json'), JSON.stringify({
    version: 1, id: 'invalid', title: 'Invalid', blocks: [{ type: 'notice', message: 7 }]
  }));
  await writeFile(join(directory, 'duplicate.json'), JSON.stringify({
    version: 1, id: 'duplicate', title: 'Duplicate',
    blocks: [{ type: 'counter', id: 'clicks' }, { type: 'counter', id: 'clicks' }]
  }));
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;
  const get = async path => {
    const r = await fetch(origin + path);
    return { status: r.status, html: await r.text() };
  };
  const post = async path => fetch(origin + path, {
    method: 'POST', body: new URLSearchParams(), headers: { origin }, redirect: 'manual'
  });
  const initial = await get('/example');
  assert.equal(initial.status, 200);
  assert.match(initial.html, /<aside>Heads up &lt;team&gt;<\/aside>/);
  assert.match(initial.html, /Clicks: 0/);
  const posted = await post('/example/clicks');
  assert.equal(posted.status, 303);
  assert.equal(posted.headers.get('location'), '/example');
  await posted.text();
  assert.match((await get('/example')).html, /Clicks: 1/);
  const missing = await post('/example/notice');
  assert.equal(missing.status, 404);
  await missing.text();
  const index = await get('/');
  assert.match(index.html, /invalid\.json: blocks\[0\]\.message must be/);
  assert.match(index.html, /duplicate\.json: blocks\[1\]: duplicate action block id/);
});

test('the registry rejects duplicate registrations and malformed handlers', () => {
  const registry = createBuiltinRegistry().register('notice', notice);
  assert.throws(() => registry.register('notice', notice), /Duplicate capability type/);
  assert.throws(() => registry.register('bad', { validate() {} }), /validate and render/);
  assert.throws(() => registry.register('bad', { ...notice, action: true }), /action must be a function/);
});
