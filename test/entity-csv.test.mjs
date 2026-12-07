import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { planEntityCsv, previewEntityCsv } from '../src/entity-csv.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createFileStorage } from '../src/storage.mjs';

function fixture() {
  return validate({
    version: 1, id: 'csv-fixture', title: 'CSV fixture',
    entities: [
      { id: 'sites', label: 'Sites', fields: [{ id: 'name', label: 'Name', type: 'text', required: true }] },
      { id: 'equipment', label: 'Equipment', unique: [['tag']], fields: [
        { id: 'tag', label: 'Tag', type: 'text', required: true },
        { id: 'name', label: 'Name', type: 'text' },
        { id: 'site', label: 'Site', type: 'reference', target: 'sites', required: true },
        { id: 'count', label: 'Count', type: 'number' },
        { id: 'available', label: 'Available', type: 'boolean', default: false },
        { id: 'inspected', label: 'Inspected', type: 'date' },
        { id: 'shift', label: 'Shift', type: 'time' }
      ] }
    ],
    blocks: [{ type: 'text', heading: 'CSV', body: 'Fictional assets only.' }]
  }, createBuiltinRegistry());
}

const csv = '\ufefftag,name,site,count,available,inspected,shift\r\n' +
  'A,"Crate, ""large""\r\n日本語",yard,12.5,true,2024-02-29,09:30\r\n' +
  'A,duplicate in input,yard,0,false,,\r\n' +
  'RESERVED,archived tag,yard,4,false,,\r\n' +
  'C,missing reference,gone,,false,,\r\n' +
  'D,invalid day,yard,2,false,2026-02-29,\r\n' +
  'E,second valid record,yard,,,,\r\n' +
  'F,wrong number of cells\r\n';

test('entity CSV preview uses typed form rules, rejects duplicates and hides field data', async t => {
  const app = fixture();
  const root = await mkdtemp(join(tmpdir(), 'sintheto-csv-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'records'), blueprint = join(root, 'app.json'), file = join(root, 'equipment.csv');
  await Promise.all([writeFile(blueprint, JSON.stringify(app)), writeFile(file, csv)]);
  const storage = createFileStorage(path);
  const stored = [{ id: 'reserved-id', archivedAt: new Date(0).toISOString(), values: { tag: 'RESERVED', site: 'yard' } }];
  storage.save('entity', app.id, 'equipment', stored);
  storage.save('entity', app.id, 'sites', [
    { id: 'yard', values: { name: 'Fictional yard' } },
    { id: 'gone', archivedAt: new Date(0).toISOString(), values: { name: 'Archived site' } }
  ]);
  const opts = { app, entityId: 'equipment', csv, storage };
  const { report, accepted } = planEntityCsv(opts);
  assert.equal(report.rows, 7);
  assert.equal(report.accepted, 2);
  assert.equal(report.rejected, 5);
  assert.deepEqual(report.examples.map(({ line, code }) => [line, code]), [
    [4, 'duplicate'], [5, 'duplicate'], [6, 'invalid-value'], [7, 'invalid-value'], [9, 'column-count']
  ]);
  assert.deepEqual(accepted[0], { tag: 'A', name: 'Crate, "large"\r\n日本語',
    site: 'yard', count: 12.5, available: true, inspected: '2024-02-29', shift: '09:30' });
  assert.deepEqual(accepted[1], { tag: 'E', name: 'second valid record', site: 'yard', available: false });
  assert.deepEqual(previewEntityCsv(opts), report);
  assert.doesNotMatch(JSON.stringify(report), /Crate|RESERVED|日本語|2026-02-29|yard/);
  assert.throws(() => previewEntityCsv({ ...opts, csv: 'tag,tag\nx,y' }), /distinct declared/);
  assert.throws(() => previewEntityCsv({ ...opts, csv: 'tag,unknown\nx,y' }), /distinct declared/);
  assert.throws(() => previewEntityCsv({ ...opts, csv: 'tag\n"unclosed' }), /Malformed CSV near line 2/);
  assert.throws(() => previewEntityCsv({ ...opts, csv: 'tag\n"x"y' }), /Malformed CSV near line 2/);

  const args = ['src/cli.mjs', 'entity-import', blueprint, 'equipment', file, '--data-dir', path];
  const cli = spawnSync(process.execPath, [...args, '--dry-run'], { encoding: 'utf8' });
  assert.equal(cli.status, 1, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout).examples, report.examples);
  assert.match(JSON.parse(cli.stdout).digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(storage.read('entity', app.id, 'equipment'), stored);
  assert.equal(spawnSync(process.execPath, args, { encoding: 'utf8' }).status, 1);
  await writeFile(file, Buffer.from([0xff, 0xc2]));
  const invalidEncoding = spawnSync(process.execPath, [...args, '--dry-run'], { encoding: 'utf8' });
  assert.equal(invalidEncoding.status, 1);
  assert.match(invalidEncoding.stderr, /UTF-8|utf-8/i);
  assert.deepEqual(storage.read('entity', app.id, 'equipment'), stored);
});

test('CSV apply requires an exact preview, defaults to all-or-nothing and preserves archived rows', async t => {
  const app = fixture();
  const root = await mkdtemp(join(tmpdir(), 'sintheto-csv-apply-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'records'), blueprint = join(root, 'app.json'), file = join(root, 'equipment.csv');
  const storage = createFileStorage(path);
  const stored = [{ id: 'old', archivedAt: new Date(0).toISOString(), values: { tag: 'RESERVED', site: 'yard' } }];
  const sites = [{ id: 'yard', values: { name: 'Fictional yard' } }];
  storage.save('entity', app.id, 'equipment', stored);
  storage.save('entity', app.id, 'sites', sites);
  const mixed = 'tag,site,count\nA,yard,1.5\nRESERVED,yard,4\nBAD,missing,3\n';
  await Promise.all([writeFile(blueprint, JSON.stringify(app)), writeFile(file, mixed)]);
  const args = ['src/cli.mjs', 'entity-import', blueprint, 'equipment', file, '--data-dir', path];
  const cli = (...flags) => spawnSync(process.execPath, [...args, ...flags], { encoding: 'utf8' });
  const dry = cli('--dry-run');
  assert.equal(dry.status, 1, dry.stderr);
  const { digest, examples } = JSON.parse(dry.stdout);
  assert.equal(cli('--dry-run', '--accept-valid').status, 1);
  assert.equal(cli('--dry-run', '--expect-digest', digest).status, 1);
  const blocked = cli('--expect-digest', digest);
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.deepEqual(JSON.parse(blocked.stdout), { ...JSON.parse(dry.stdout), imported: 0, blocked: true });
  assert.deepEqual(storage.read('entity', app.id, 'equipment'), stored);

  await writeFile(file, mixed.replace(',1.5', ',2.5'));
  assert.match(cli('--expect-digest', digest, '--accept-valid').stderr, /changed.*dry run/);
  await writeFile(file, mixed);
  storage.save('entity', app.id, 'sites', [{ ...sites[0], archivedAt: new Date(0).toISOString() }]);
  assert.match(cli('--expect-digest', digest, '--accept-valid').stderr, /changed.*dry run/);
  assert.deepEqual(storage.read('entity', app.id, 'equipment'), stored);
  storage.save('entity', app.id, 'sites', sites);

  const partial = cli('--expect-digest', digest, '--accept-valid');
  assert.equal(partial.status, 0, partial.stderr);
  assert.deepEqual(JSON.parse(partial.stdout), { ...JSON.parse(dry.stdout), examples, imported: 1, blocked: false });
  const [archived, imported] = storage.read('entity', app.id, 'equipment');
  assert.deepEqual(archived, stored[0]);
  assert.match(imported.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(imported.values, { tag: 'A', site: 'yard', count: 1.5, available: false });
  assert.match(cli('--expect-digest', digest, '--accept-valid').stderr, /changed.*dry run/);
  assert.deepEqual(storage.read('entity', app.id, 'equipment'), [archived, imported]);

  await writeFile(file, 'tag,site,count\nD,yard,0\n');
  const clean = cli('--dry-run');
  assert.equal(clean.status, 0, clean.stderr);
  const applied = cli('--expect-digest', JSON.parse(clean.stdout).digest);
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(JSON.parse(applied.stdout).imported, 1);
  assert.deepEqual(storage.read('entity', app.id, 'equipment').map(row => row.values.tag), ['RESERVED', 'A', 'D']);
});
