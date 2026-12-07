import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { createAppServer } from '../src/server.mjs';

const registry = createBuiltinRegistry();

function buildApp(extra = {}) {
  return validate({
    version: 1,
    id: 'assets',
    title: 'Asset Registry',
    entities: [
      {
        id: 'sites', label: 'Sites',
        fields: [{ id: 'name', label: 'Site name', type: 'text', required: true }]
      },
      {
        id: 'assets', label: 'Assets',
        unique: [['tag']],
        fields: [
          { id: 'tag', label: 'Asset tag', type: 'text', required: true },
          { id: 'name', label: 'Equipment name', type: 'text', required: true },
          { id: 'site', label: 'Site', type: 'reference', target: 'sites', required: true },
          { id: 'units', label: 'Units', type: 'number', default: 1 },
          { id: 'calibrated', label: 'Calibrated', type: 'boolean', default: false },
          { id: 'inspected', label: 'Last inspected', type: 'date' }
        ]
      }
    ],
    pages: [
      {
        id: 'home', title: 'Asset Registry',
        blocks: [
          {
            type: 'operations-overview', eyebrow: 'INVENTORY', heading: 'Assets overview', body: 'Track calibrated tools.',
            entitySource: 'assets',
            links: [{ page: 'sites', label: 'Manage sites' }],
            metrics: [{ label: 'Active assets', page: 'home' }]
          },
          { type: 'entity-form', id: 'add-asset', heading: 'Add asset', entity: 'assets' },
          {
            type: 'entity-list', id: 'board', heading: 'Registered assets', entity: 'assets',
            columns: ['tag', 'name', 'site', 'units', 'calibrated', 'inspected'],
            search: ['tag', 'name'], filters: ['calibrated'], sort: ['tag'],
            editable: true, lifecycle: true, portability: true
          }
        ]
      },
      {
        id: 'sites', title: 'Sites',
        blocks: [
          { type: 'entity-form', id: 'add-site', heading: 'Add site', entity: 'sites' },
          { type: 'entity-list', id: 'site-list', heading: 'Site list', entity: 'sites', columns: ['name'], editable: true, lifecycle: true }
        ]
      }
    ],
    ...extra
  }, registry);
}

test('entity-list supports archive/restore lifecycle with unique checks and typed CSV dry-run preview, import, and export', async t => {
  const definition = buildApp();
  const storage = createMemoryStorage();
  const northId = '10000000-0000-4000-8000-000000000001';
  const southId = '10000000-0000-4000-8000-000000000002';
  storage.save('entity', 'assets', 'sites', [
    { id: northId, values: { name: 'North annex' } },
    { id: southId, values: { name: 'South annex' } }
  ]);
  const initialAssetId = '20000000-0000-4000-8000-000000000001';
  storage.save('entity', 'assets', 'assets', [
    { id: initialAssetId, values: { tag: 'TAG-01', name: 'Generator, Backup', site: northId, units: 2, calibrated: true, inspected: '2026-12-01' } }
  ]);

  const server = createAppServer({ registry, storage, getDefinitions: () => ({ apps: new Map([[definition.id, definition]]), errors: [] }) });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;

  const get = async path => {
    const res = await fetch(origin + path);
    assert.equal(res.status, 200, 'GET ' + path);
    return { text: await res.text(), headers: res.headers };
  };
  const post = async (path, fields) => {
    const res = await fetch(origin + path, {
      method: 'POST', headers: { origin }, body: new URLSearchParams(fields), redirect: 'manual'
    });
    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  };

  // Preview CSV with valid rows, existing duplicate, intra-batch duplicate, and typed validation rejections.
  const csvInput = [
    'tag,name,site,units,calibrated,inspected',
    'TAG-01,Duplicate of existing,' + northId + ',1,true,2026-12-01',
    'TAG-02,"Compressor, Main",' + southId + ',3,true,2026-12-05',
    'TAG-02,Duplicate inside CSV,' + northId + ',1,false,2026-12-05',
    'TAG-03,Missing required site,,2,true,2026-12-02',
    'TAG-04,Bad number,' + southId + ',not-a-number,false,2026-12-02',
    'TAG-05,Laser level,' + northId + ',1,false,2026-12-06'
  ].join('\n');

  const preview = await post('/assets/board/import', { stage: 'preview', csv: csvInput });
  assert.equal(preview.status, 200);
  assert.match(preview.html, /Checked <strong>6<\/strong> row\(s\): <strong>2<\/strong> valid, <strong>2<\/strong> duplicate\(s\), <strong>2<\/strong> rejected\./);
  assert.match(preview.html, /Row 2: Duplicate combination for Asset tag \(already exists\)\./);
  assert.match(preview.html, /Row 4: Duplicate combination for Asset tag \(repeated in CSV\)\./);
  assert.match(preview.html, /Row 5: Site is required\./);
  assert.match(preview.html, /Row 6: Units must be a number\./);
  assert.match(preview.html, /Import 2 valid record\(s\)/);
  assert.equal(storage.read('entity', 'assets', 'assets').length, 1);

  const digest = preview.html.match(/name="digest" value="([a-f0-9]{64})"/)[1];

  // Stale / mismatched digest refuses commit without writing records.
  const wrongDigest = await post('/assets/board/import', { stage: 'commit', csv: csvInput, digest: '0'.repeat(64) });
  assert.equal(wrongDigest.status, 409);
  assert.match(wrongDigest.html, /Preview the CSV again/);
  assert.equal(storage.read('entity', 'assets', 'assets').length, 1);

  // Valid commit imports only the 2 valid rows.
  const committed = await post('/assets/board/import', { stage: 'commit', csv: csvInput, digest });
  assert.deepEqual({ status: committed.status, location: committed.location }, { status: 303, location: '/assets' });
  const allAfterImport = storage.read('entity', 'assets', 'assets');
  assert.equal(allAfterImport.length, 3);
  assert.ok(allAfterImport.some(r => r.values.tag === 'TAG-02' && r.values.name === 'Compressor, Main' && r.values.units === 3));
  assert.ok(allAfterImport.some(r => r.values.tag === 'TAG-05' && r.values.calibrated === false));

  // Archive TAG-01, confirm overview count decreases and unique tag becomes reusable.
  const detailPage = (await get('/assets?board.record=' + initialAssetId)).text;
  const rev1 = detailPage.match(/action="\/assets\/board\/[^"]+\/archive"[\s\S]*?name="_sintheto_revision" value="([a-f0-9]{64})"/)[1];
  assert.equal((await post('/assets/board/' + initialAssetId + '/archive', { _sintheto_revision: 'stale' })).status, 409);
  const archived = await post('/assets/board/' + initialAssetId + '/archive', { _sintheto_revision: rev1 });
  assert.equal(archived.status, 303);

  const activeHome = (await get('/assets')).text;
  assert.match(activeHome, /Active assets<\/dt><dd>2<\/dd>/);
  assert.match(activeHome, /2 matching records/);
  assert.doesNotMatch(activeHome.split('<form class="entity-entry"')[0], /Generator, Backup/);

  // Archiving a referenced site hides it from entity-form picker while keeping existing detail display intact.
  const siteDetail = (await get('/assets/sites?site-list.record=' + southId)).text;
  const siteRev = siteDetail.match(/action="\/assets\/site-list\/[^"]+\/archive"[\s\S]*?name="_sintheto_revision" value="([a-f0-9]{64})"/)[1];
  assert.equal((await post('/assets/site-list/' + southId + '/archive', { _sintheto_revision: siteRev })).status, 303);
  const formSelect = (await get('/assets')).text.match(/<select name="site"[\s\S]*?<\/select>/)[0];
  assert.ok(formSelect.includes(northId));
  assert.ok(!formSelect.includes(southId));

  // Reuse archived TAG-01 in a new active asset; trying to restore original TAG-01 fails 409 conflict.
  assert.equal((await post('/assets/add-asset', {
    tag: 'TAG-01', name: 'Replacement Generator', site: northId, units: '1', calibrated: 'true'
  })).status, 303);
  const replacementId = storage.read('entity', 'assets', 'assets').find(r => r.values.name === 'Replacement Generator').id;

  const archivedList = (await get('/assets?board.archived=archived&board.record=' + initialAssetId)).text;
  assert.match(archivedList, /1 matching record/);
  assert.match(archivedList, /Archived/);
  assert.match(archivedList, /Restore record/);
  assert.doesNotMatch(archivedList, /Save record/); // Archived records are read-only until restored.
  const restoreRev = archivedList.match(/action="\/assets\/board\/[^"]+\/restore[^"]*"[\s\S]*?name="_sintheto_revision" value="([a-f0-9]{64})"/)[1];
  const conflictRestore = await post('/assets/board/' + initialAssetId + '/restore', { _sintheto_revision: restoreRev });
  assert.equal(conflictRestore.status, 409);
  assert.match(conflictRestore.html, /already uses this combination: Asset tag/);

  // Editing an archived record directly also returns 409.
  assert.equal((await post('/assets/board/' + initialAssetId, {
    _sintheto_revision: restoreRev, tag: 'TAG-99', name: 'Edited', site: northId
  })).status, 409);

  // Export CSV (active vs including archived) preserves quoted values, booleans, and headers.
  const activeCsv = await get('/assets/board/export.csv');
  assert.match(activeCsv.headers.get('content-type'), /^text\/csv/);
  assert.equal(activeCsv.headers.get('content-disposition'), 'attachment; filename="assets.csv"');
  assert.match(activeCsv.text, /^tag,name,site,units,calibrated,inspected\r\n/);
  assert.match(activeCsv.text, /TAG-02,"Compressor, Main",/);
  assert.doesNotMatch(activeCsv.text, /"Generator, Backup"/);

  const allCsv = await get('/assets/board/export.csv?includeArchived=1');
  assert.match(allCsv.text, /^tag,name,site,units,calibrated,inspected,archivedAt\r\n/);
  assert.match(allCsv.text, /TAG-01,"Generator, Backup",/);

  // Archive replacement, then restore original TAG-01 cleanly.
  const repDetail = (await get('/assets?board.record=' + replacementId)).text;
  const repRev = repDetail.match(/action="\/assets\/board\/[^"]+\/archive"[\s\S]*?name="_sintheto_revision" value="([a-f0-9]{64})"/)[1];
  assert.equal((await post('/assets/board/' + replacementId + '/archive', { _sintheto_revision: repRev })).status, 303);
  const restored = await post('/assets/board/' + initialAssetId + '/restore', { _sintheto_revision: restoreRev });
  assert.equal(restored.status, 303);
  assert.match((await get('/assets?board.q=Generator')).text, /Generator, Backup/);
});

test('lifecycle rejects non-editable lists and protected CSV export checks app read permission', async t => {
  assert.throws(() => validate({
    version: 1, id: 'bad', title: 'Bad',
    entities: [{ id: 'items', label: 'Items', fields: [{ id: 'name', label: 'Name', type: 'text' }] }],
    blocks: [{ type: 'entity-list', id: 'list', heading: 'Items', entity: 'items', columns: ['name'], lifecycle: true }]
  }, registry), /lifecycle requires editable/);

  const protectedApp = buildApp({ access: { readRoles: ['reader', 'editor'], writeRoles: ['editor'] } });
  const storage = createMemoryStorage();
  const server = createAppServer({
    registry, storage, requireIdentity: true,
    authenticate: req => req.headers['x-role'] ? { id: 'u1', roles: [req.headers['x-role']] } : null,
    getDefinitions: () => ({ apps: new Map([[protectedApp.id, protectedApp]]), errors: [] })
  });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await ready;
  const origin = 'http://127.0.0.1:' + server.address().port;

  assert.equal((await fetch(origin + '/assets/board/export.csv')).status, 401);
  assert.equal((await fetch(origin + '/assets/board/export.csv', { headers: { 'x-role': 'other' } })).status, 403);
  assert.equal((await fetch(origin + '/assets/board/export.csv', { headers: { 'x-role': 'reader' } })).status, 200);
  assert.equal((await fetch(origin + '/assets/board/import', {
    method: 'POST', headers: { origin, 'x-role': 'reader' },
    body: new URLSearchParams({ stage: 'preview', csv: 'tag\nA' })
  })).status, 403);
});
