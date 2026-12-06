import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { createAppServer } from '../src/server.mjs';

test('maximum multilingual fields fit the runtime form budget without removing body limits', async t => {
  const fields = Array.from({ length: 100 }, (_, i) => ({
    id: 'f' + String(i).padStart(2, '0') + 'x'.repeat(45), label: 'Field ' + (i + 1), type: 'text', required: true
  }));
  const textFields = Array.from({ length: 8 }, (_, i) => ({ id: 'detail-' + i, label: 'Detail ' + i, required: true }));
  const registry = createBuiltinRegistry();
  const definition = validate({
    version: 1, id: 'forms', title: 'Forms', entities: [{ id: 'notes', label: 'Notes', fields }],
    pages: [{ id: 'home', title: 'Forms', blocks: [
      { type: 'entity-form', id: 'create-note', heading: 'Create note', entity: 'notes' },
      { type: 'entity-list', id: 'notes-list', heading: 'Notes list', entity: 'notes', columns: [fields[0].id], editable: true },
      { type: 'workflow', id: 'requests', heading: 'Requests', fieldLabel: 'Title', initial: 'submitted',
        states: [{ id: 'submitted', label: 'Submitted' }], textFields }
    ] }]
  }, registry);
  const storage = createMemoryStorage();
  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[definition.id, definition]]) }) });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const submit = (path, body) => fetch(origin + path, { method: 'POST', headers: { origin }, body, redirect: 'manual' });
  const read = () => storage.read('entity', 'forms', 'notes');
  const text = '界'.repeat(500);
  const values = Object.fromEntries(fields.map(field => [field.id, text]));
  const body = new URLSearchParams(values);
  assert.ok(body.toString().length > 450_000);
  assert.equal((await submit('/forms/create-note', body)).status, 303);
  const [row] = read();
  assert.deepEqual(row.values, values);

  const editor = await (await fetch(origin + '/forms?notes-list.record=' + row.id)).text();
  assert.match(editor, /maxlength="500"/);
  body.set('_sintheto_revision', editor.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/)[1]);
  const mixed = '界'.repeat(491) + '📦📦 & + ';
  // Use a preserved trailing character to exercise spaces and plus signs.
  body.set(fields[0].id, mixed.trimEnd() + '界');
  assert.equal(body.get(fields[0].id).length, 500);
  assert.equal((await submit('/forms/notes-list/' + row.id, body)).status, 303);
  assert.equal(read()[0].values[fields[0].id], mixed.trimEnd() + '界');

  const intake = new URLSearchParams({ text: '界'.repeat(200),
    ...Object.fromEntries(textFields.map(field => [field.id, '界'.repeat(100)])) });
  assert.equal((await submit('/forms/requests', intake)).status, 303);
  assert.equal(storage.read('workflow', 'forms', 'requests')[0].values['detail-7'].length, 100);
  intake.set('detail-7', '界'.repeat(101));
  assert.equal((await submit('/forms/requests', intake)).status, 422);

  const oversized = await submit('/forms/create-note', new URLSearchParams({ ignored: 'x'.repeat(512 * 1024) }));
  assert.equal(oversized.status, 413);
  assert.equal(oversized.headers.get('connection'), 'close');
  assert.match(await oversized.text(), /shorten long text or remove repeated fields/);

  const chunked = await new Promise((resolve, reject) => {
    const send = request(origin + '/forms/requests', { method: 'POST',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' } }, resolve);
    send.once('error', reject);
    send.write('text=valid&padding=');
    send.end('x'.repeat(25_000));
  });
  assert.equal(chunked.statusCode, 413);
  chunked.resume();
  assert.equal(read().length, 1);
  assert.equal(storage.read('workflow', 'forms', 'requests').length, 1);
});
