import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { createAppServer } from '../src/server.mjs';
import { approveRelease, publishRelease, ReleaseDataError, releaseDefinitions, releaseStatus, stageRelease } from '../src/releases.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { enterDurableState } from '../src/workflow-durable.mjs';

test('release data check preserves a Facilities hold and pending work around rejected and safe changes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-release-data-'));
  const drafts = join(root, 'drafts'), directory = join(root, 'releases'), dataDirectory = join(root, 'records');
  const other = join(root, 'empty');
  await Promise.all([mkdir(drafts), mkdir(other)]);
  let server;
  t.after(async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const json = async path => JSON.parse(await readFile(path, 'utf8'));
  const facilities = await json('apps/hospital-facilities.json');
  const onboarding = await json('apps/onboarding.json');
  const fixtures = await json('examples/templates/hospital-facilities-fixtures.json');
  const file = join(drafts, 'facilities.json');
  await writeFile(file, JSON.stringify(facilities));
  await writeFile(join(drafts, 'onboarding.json'), JSON.stringify(onboarding));
  const storage = createFileStorage(dataDirectory);
  for (const { scope, collection, rows } of fixtures) storage.save(scope, facilities.id, collection, rows);
  const provision = onboarding.blocks.find(block => block.id === 'provision');
  const pending = enterDurableState(provision, { id: 'pending-fixture', state: 'hold', text: 'Fictional device' }, 'approval', 10_000).record;
  storage.save('workflow', onboarding.id, 'provision', [pending]);

  const base = ['--release-dir', directory];
  const records = ['--data-dir', dataDirectory];
  const run = (command, ...args) => spawnSync(process.execPath, ['src/cli.mjs', command, ...args], { encoding: 'utf8' });
  const success = (command, ...args) => {
    const result = run(command, ...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const first = success('publish', drafts, ...base, ...records).split(' ').at(-1);
  const registry = createBuiltinRegistry();
  server = createAppServer({ registry, storage, workflow: { now: () => 0 },
    getDefinitions: releaseDefinitions({ directory, registry }) });
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const host = 'http://127.0.0.1:' + server.address().port;
  const board = async () => (await fetch(host + '/hospital-facilities/equipment?availability-board.q=TC-108')).text();
  assert.match(await board(), /TC-108[\s\S]*<td>On hold<\/td>/);

  const removedState = structuredClone(facilities);
  const block = removedState.pages.find(page => page.id === 'queue').blocks.find(block => block.id === 'repairs');
  block.states = block.states.filter(state => state.id !== 'in-repair');
  for (const state of block.states) {
    if (state.next?.includes('in-repair')) state.next = state.next.map(next => next === 'in-repair' ? 'release-review' : next)
      .filter(next => next !== state.id);
  }
  block.exclusiveActive.states = block.exclusiveActive.states.filter(state => state !== 'in-repair');
  const metrics = removedState.pages[0].blocks[0];
  metrics.metrics = metrics.metrics.map(metric => ({ ...metric, states: metric.states.filter(state => state !== 'in-repair') }))
    .filter(metric => metric.states.length);
  await writeFile(file, JSON.stringify(removedState));
  const unsafe = run('check-release', drafts, ...base, ...records);
  assert.equal(unsafe.status, 1, unsafe.stderr);
  assert.ok(unsafe.stdout, unsafe.stderr);
  const report = JSON.parse(unsafe.stdout);
  assert.equal(report.current, first);
  assert.equal(report.contractCompatible, false);
  assert.equal(report.affectedRecords, 1);
  assert.deepEqual(report.scanned, { records: 9, pendingJobs: 1 });
  assert.ok(report.examples.some(issue => issue.code === 'unknown-workflow-state' &&
    issue.record === '51000000-0000-4000-8000-000000000001'));
  assert.doesNotMatch(unsafe.stdout, /Loose frame handle|Fictional device/);
  assert.match(run('publish', drafts, ...base, ...records).stderr, /1 affected records/);
  assert.equal(JSON.parse(success('releases', ...base)).active, first);
  assert.match(await board(), /<td>On hold<\/td>/);

  const requiresField = structuredClone(facilities);
  requiresField.entities[0].fields.push({ id: 'inspection-code', label: 'Inspection code', type: 'text', required: true });
  await writeFile(file, JSON.stringify(requiresField));
  const required = JSON.parse(run('check-release', drafts, ...base, ...records).stdout);
  assert.equal(required.affectedRecords, 5);
  assert.ok(required.examples.every(issue => issue.code === 'required-field-missing'));

  const presentation = { ...facilities, title: 'Facilities Desk Refresh' };
  await writeFile(file, JSON.stringify(presentation));
  assert.equal(JSON.parse(success('check-release', drafts, ...base, ...records)).issues, 0);
  assert.match(run('publish', drafts, ...base).stderr, /requires a record storage check/);
  assert.match(run('publish', drafts, ...base, '--data-dir', other).stderr, /record directory enrolled/);
  const second = success('publish', drafts, ...base, ...records).split(' ').at(-1);
  assert.notEqual(second, first);
  assert.match(await board(), /Facilities Desk Refresh[\s\S]*<td>On hold<\/td>/);
  assert.deepEqual(storage.read('workflow', onboarding.id, 'provision'), [pending]);
  for (const { scope, collection, rows } of fixtures) assert.deepEqual(storage.read(scope, facilities.id, collection), rows);
});

test('reviewed activation rechecks records changed after staging', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-release-recheck-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const drafts = join(root, 'drafts'), directory = join(root, 'releases');
  await mkdir(drafts);
  const path = join(drafts, 'facilities.json');
  const definition = JSON.parse(await readFile('apps/hospital-facilities.json', 'utf8'));
  const fixtures = JSON.parse(await readFile('examples/templates/hospital-facilities-fixtures.json', 'utf8'));
  const registry = createBuiltinRegistry();
  const storage = createFileStorage(join(root, 'records'));
  const settings = { directory, registry, storage };
  for (const { scope, collection, rows } of fixtures) storage.save(scope, definition.id, collection, rows);
  await writeFile(path, JSON.stringify(definition));
  const first = await publishRelease({ ...settings, drafts });
  await writeFile(path, JSON.stringify({ ...definition, title: 'New title' }));
  const review = await stageRelease({ ...settings, drafts, resolveOperator: () => ({ uid: 10, username: 'preparer' }) });
  assert.ok(review.checks.includes('Record storage compatibility'));
  const [equipment, repairs] = fixtures;
  const corrupted = structuredClone(equipment.rows);
  corrupted[0].values.tag = corrupted[1].values.tag;
  storage.save('entity', definition.id, 'equipment', corrupted);
  const wrongReferences = structuredClone(repairs.rows);
  wrongReferences[0].values.asset = 'does-not-exist';
  storage.save('workflow', definition.id, 'repairs', wrongReferences);
  const approval = { ...settings, reviewId: review.id, resolveOperator: () => ({ uid: 11, username: 'reviewer' }) };
  await assert.rejects(approveRelease(approval), error => error instanceof ReleaseDataError &&
    error.report.contractCompatible && error.report.affectedRecords === 3 &&
    error.report.examples.some(issue => issue.code === 'unique-conflict') &&
    error.report.examples.some(issue => issue.code === 'broken-reference'));
  assert.equal((await releaseStatus(directory)).active, first);
  assert.equal((await releaseStatus(directory)).pendingReview.id, review.id);
  for (const { scope, collection, rows } of fixtures) storage.save(scope, definition.id, collection, rows);
  assert.equal(await approveRelease(approval), review.release);
});
