import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';
import { createPresentation } from '../src/presentation.mjs';
import { customerTable } from '../examples/customer-table-host.mjs';

test('one blueprint uses default and customer tables with the same bounded data and actions', async t => {
  const dataDirectory = await mkdtemp(join(tmpdir(), 'sintheto-customer-renderer-'));
  const servers = [];
  t.after(async () => {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    await rm(dataDirectory, { recursive: true, force: true });
  });
  async function start(renderers) {
    const server = createAppServer({ directory: 'apps', dataDirectory, renderers });
    const ready = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    servers.push(server);
    await ready;
    return 'http://127.0.0.1:' + server.address().port;
  }
  const models = [];
  const custom = await start({ entityTableV1(model, helpers) {
    models.push(model);
    return customerTable(model, helpers);
  } });
  const send = (base, path, values) => fetch(base + path, {
    method: 'POST', body: new URLSearchParams(values), headers: { origin: base }, redirect: 'manual'
  });
  const fetchPage = async (base, path) => {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    return res.text();
  };
  for (const name of ['Alice <north>', 'Ben', 'Cora', 'Davis', 'Elias']) {
    const response = await send(custom, '/directory/create-entry', { name, area: name === 'Elias' ? 'South' : 'North' });
    assert.equal(response.status, 303);
    await response.text();
  }
  const stock = await start();
  const first = '/directory?entries.filter-area=North&entries.sort=name';
  const stockPage = await fetchPage(stock, first);
  const customerPage = await fetchPage(custom, first);
  assert.doesNotMatch(stockPage, /class="customer-table"/);
  assert.match(customerPage, /class="customer-table"/);
  assert.match(customerPage, /Alice &lt;north&gt;/);
  assert.match(customerPage, /4 matching records/);
  const model = models.at(-1);
  assert.deepEqual(Object.keys(model).sort(), ['caption', 'headers', 'rows']);
  assert.ok(Object.isFrozen(model.rows[0].cells));
  assert.deepEqual(model.rows.map(row => row.cells[0]), ['Alice <north>', 'Ben', 'Cora']);
  const nextPage = '/directory?entries.filter-area=North&entries.sort=name&entries.page=2';
  assert.match(await fetchPage(custom, nextPage), /Davis/);
  assert.match(await fetchPage(stock, nextPage), /Davis/);
  const recordLink = model.rows[0].href;
  assert.match(stockPage, new RegExp(recordLink.replace('?', '\\?').replaceAll('&', '&amp;')));
  const recordId = new URL(recordLink, stock).searchParams.get('entries.record');
  const editable = await fetchPage(custom, recordLink);
  assert.match(editable, /Save record/);
  const [, revision] = editable.match(/name="_sintheto_revision" value="([a-f0-9]{64})"/);
  const saved = await send(custom, '/directory/entries/' + recordId, {
    name: 'Alice Updated', area: 'North', _sintheto_revision: revision
  });
  assert.equal(saved.status, 303);
  await saved.text();
  assert.match(await fetchPage(stock, recordLink), /Alice Updated/);

  const list = await fetchPage(custom, '/directory/focus?focus-list.q=Alice');
  const selectedLink = models.at(-1).rows[0].href;
  assert.match(list, /entity-mobile-cards/);
  assert.match(list, /entity-adaptive-table/);
  assert.match(selectedLink, /focus-list\.q=Alice/);
  const selected = await fetchPage(custom, selectedLink);
  assert.match(selected, /aria-current="true"/);
  assert.match(selected, /Selected member/);
  assert.match(selected, /Alice Updated/);
});

test('only trusted host functions can populate known presentation slots', () => {
  for (const renderers of [null, { entityTableV1: 'https://example.com/remote.js' }, { unknown() {} }]) {
    assert.throws(() => createPresentation(renderers), /presentation/i);
  }
  const presentation = createPresentation({ entityTableV1: () => Promise.resolve('<table></table>') });
  assert.throws(() => presentation.render('entityTableV1', null, null, null), /must return non-empty HTML/);
});
