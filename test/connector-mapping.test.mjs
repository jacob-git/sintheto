import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { previewConnectorMapping, validateConnectorMapping } from '../src/connector-mapping.mjs';
import { createStudioServer } from '../src/studio.mjs';

const sampleEntity = {
  id: 'vendor-item',
  label: 'Vendor Item',
  fields: [
    { id: 'sku', label: 'SKU', type: 'text', required: true },
    { id: 'title', label: 'Title', type: 'text', required: true },
    { id: 'unit-cost', label: 'Unit Cost', type: 'number', currency: 'USD', required: true },
    { id: 'in-stock', label: 'In Stock', type: 'boolean', default: true },
    { id: 'delivery-date', label: 'Delivery Date', type: 'date' }
  ],
  computed: [
    { id: 'display', label: 'Display', op: 'concat', fields: ['sku', 'title'], separator: ' - ' }
  ]
};

const erpConnector = {
  name: 'erp',
  permissions: ['erp:read'],
  operations: {
    'list-items': {
      mode: 'read',
      rows: {
        ext_sku: 'text',
        ext_name: 'text',
        price_str: 'text',
        available_flag: 'text',
        shipped_at: 'text'
      }
    }
  }
};

function studioHeaders(server, path) {
  const origin = 'http://127.0.0.1:' + server.address().port;
  return { origin, url: origin + path };
}

test('validateConnectorMapping and previewConnectorMapping enforce schemas, conversions, duplicates, and reconciliation', () => {
  const op = erpConnector.operations['list-items'];
  // Note: connector field IDs in defineConnector are lowercase slugs, check custom schema here.
  const connectorWithSlugs = {
    name: 'erp',
    operations: {
      'list-items': {
        mode: 'read',
        rows: { sku: 'text', title: 'text', price: 'text', available: 'text', due: 'text' }
      }
    }
  };
  const operation = connectorWithSlugs.operations['list-items'];

  // Rejects unknown source field, computed target field, and duplicate target field.
  assert.throws(() => validateConnectorMapping({
    id: 'bad-src', connector: 'erp', operation: 'list-items', entity: 'vendor-item',
    matchOn: { sourceField: 'missing', targetField: 'sku' }, onDuplicate: 'flag',
    fields: [{ source: 'sku', target: 'sku' }]
  }, { connector: connectorWithSlugs, operation, entity: sampleEntity }), /unknown source|not declared/);

  assert.throws(() => validateConnectorMapping({
    id: 'bad-computed', connector: 'erp', operation: 'list-items', entity: 'vendor-item',
    matchOn: { sourceField: 'sku', targetField: 'sku' }, onDuplicate: 'flag',
    fields: [{ source: 'sku', target: 'sku' }, { source: 'title', target: 'display' }]
  }, { connector: connectorWithSlugs, operation, entity: sampleEntity }), /computed field/);

  const validMapping = validateConnectorMapping({
    id: 'sync-items',
    connector: 'erp',
    operation: 'list-items',
    entity: 'vendor-item',
    matchOn: { sourceField: 'sku', targetField: 'sku' },
    onDuplicate: 'flag',
    fields: [
      { source: 'sku', target: 'sku', convert: 'uppercase' },
      { source: 'title', target: 'title', convert: 'trim' },
      { source: 'price', target: 'unit-cost', convert: 'number' },
      { source: 'available', target: 'in-stock', convert: 'boolean' },
      { source: 'due', target: 'delivery-date', convert: 'date', defaultValue: '2026-12-31' }
    ]
  }, { connector: connectorWithSlugs, operation, entity: sampleEntity });

  const sourceRows = [
    { sku: 'sku-01', title: '  Label Printer  ', price: '149.95', available: 'yes', due: '2026-12-20T09:00:00Z' },
    { sku: 'sku-02', title: 'Barcode Scanner', price: '89.5', available: '', due: '' },
    { sku: 'sku-01', title: 'Label Printer (Updated)', price: '155.00', available: 'true', due: '2026-12-21' },
    { sku: 'sku-03', title: 'Bad Cost Item', price: 'not-a-number', available: 'no', due: '2026-12-22' }
  ];
  const existing = [{ id: 'rec-existing', values: { sku: 'SKU-02', title: 'Old Scanner', 'unit-cost': 80 } }];

  const firstPreview = previewConnectorMapping(validMapping, sourceRows, existing, { entity: sampleEntity });
  assert.equal(firstPreview.ok, false);
  assert.deepEqual(firstPreview.summary, { total: 4, create: 1, update: 0, skip: 0, duplicate: 2, rejected: 1 });
  assert.equal(firstPreview.rows[0].values.display, 'SKU-01 - Label Printer');
  assert.equal(firstPreview.rows[0].values['in-stock'], true);
  assert.equal(firstPreview.rows[0].values['delivery-date'], '2026-12-20');
  assert.equal(firstPreview.rows[1].status, 'duplicate');
  assert.equal(firstPreview.rows[1].values['in-stock'], true); // defaulted from entity field default
  assert.equal(firstPreview.rows[1].values['delivery-date'], '2026-12-31'); // defaulted from mapping rule
  assert.equal(firstPreview.rows[2].status, 'duplicate'); // batch duplicate of SKU-01
  assert.equal(firstPreview.rows[3].status, 'rejected');

  // Reconcile the duplicate (existing), skip the batch duplicate, and fix the rejected price override.
  const reconciled = previewConnectorMapping(validMapping, sourceRows, existing, {
    entity: sampleEntity,
    decisions: {
      '1': { action: 'update' },
      '2': { action: 'skip' },
      '3': { action: 'override', overrides: { 'unit-cost': '42.50' } }
    }
  });
  assert.equal(reconciled.ok, true);
  assert.deepEqual(reconciled.summary, { total: 4, create: 2, update: 1, skip: 1, duplicate: 0, rejected: 0 });
  assert.equal(reconciled.readyRecords.length, 3);
  assert.equal(reconciled.readyRecords[2].values['unit-cost'], 42.5);
});

test('Studio /__sintheto/studio/mapping previews external records and reconciles errors end to end', async t => {
  const customConnectors = [{
    name: 'warehouse-api',
    permissions: ['warehouse:read'],
    operations: {
      'fetch-stock': {
        mode: 'read',
        rows: { sku: 'text', label: 'text', price: 'text' }
      }
    }
  }];

  const server = createStudioServer({ connectors: customConnectors });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await listening;
  const { origin } = studioHeaders(server, '');

  const page0 = await (await fetch(origin + '/__sintheto/studio')).text();
  const rev0 = /name="revision"\s+value="([^"]+)"/.exec(page0)[1];
  const loadTemplate = await fetch(origin + '/__sintheto/studio/template', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ revision: rev0, template: 'asset-register', preset: 'sample' }),
    redirect: 'manual'
  });
  assert.equal(loadTemplate.status, 303);
  await loadTemplate.text();

  const mappingGet = await fetch(origin + '/__sintheto/studio/mapping');
  assert.equal(mappingGet.status, 200);
  const mappingHtml = await mappingGet.text();
  assert.match(mappingHtml, /Declared source and destination fields/);
  assert.match(mappingHtml, /warehouse-api\.fetch-stock/);
  assert.match(mappingHtml, /Operating locations/);
  const rev1 = /name="revision"\s+value="([^"]+)"/.exec(mappingHtml)[1];

  const sampleRows = [
    { sku: 'North Yard', label: 'Chicago' },
    { sku: 'North Yard', label: 'Chicago Duplicate' },
    { sku: '   ', label: 'Midwest' }
  ];
  const previewPost = await fetch(origin + '/__sintheto/studio/mapping/preview', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      revision: rev1,
      mappingId: 'sites-sync',
      connectorOp: 'warehouse-api.fetch-stock',
      entity: 'sites',
      matchSource: 'sku',
      matchTarget: 'name',
      onDuplicate: 'flag',
      fieldCount: '2',
      source_0: 'sku', target_0: 'name', convert_0: 'trim',
      source_1: 'label', target_1: 'area', convert_1: 'trim',
      sampleRows: JSON.stringify(sampleRows)
    }),
    redirect: 'manual'
  });
  assert.equal(previewPost.status, 303);
  await previewPost.text();

  const blockedHtml = await (await fetch(origin + '/__sintheto/studio/mapping')).text();
  assert.match(blockedHtml, /data-mapping-ready="false"/);
  assert.match(blockedHtml, /Validation blocked: 1 rejected and 1 duplicate/);

  // Reconcile the duplicate (row 1 -> skip) and override the rejected blank name (row 2 -> override).
  const rec1 = await fetch(origin + '/__sintheto/studio/mapping/reconcile', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ revision: rev1, rowKey: '1', action: 'skip' }),
    redirect: 'manual'
  });
  assert.equal(rec1.status, 303);
  await rec1.text();

  const rec2 = await fetch(origin + '/__sintheto/studio/mapping/reconcile', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      revision: rev1, rowKey: '2', action: 'override', overrideField: 'name', overrideValue: 'South Depot'
    }),
    redirect: 'manual'
  });
  assert.equal(rec2.status, 303);
  await rec2.text();

  const readyHtml = await (await fetch(origin + '/__sintheto/studio/mapping')).text();
  assert.match(readyHtml, /data-mapping-ready="true"/);
  assert.match(readyHtml, /Ready to publish: 2 new, 0 update, 1 skipped/);
});
