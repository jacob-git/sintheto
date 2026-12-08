import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const run = (...args) => spawnSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });
const cli = (...args) => {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
const blueprint = {
  version: 1, id: 'release-desk', title: 'Original Release Desk',
  blocks: [
    { type: 'text', heading: 'Original release welcome', body: 'Submit an equipment request.' },
    { type: 'workflow', id: 'requests', heading: 'Requests', fieldLabel: 'Request', initial: 'submitted',
      states: [{ id: 'submitted', label: 'Submitted', next: ['approved'] }, { id: 'approved', label: 'Approved' }] }
  ]
};
async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const drafts = join(root, 'drafts');
  await mkdir(drafts);
  const directory = join(root, 'releases');
  const data = join(root, 'records');
  const flags = ['--release-dir', directory];
  const path = join(drafts, 'desk.json');
  const writeDraft = app => writeFile(path, JSON.stringify(app));
  await writeDraft(blueprint);
  return { drafts, directory, data, flags, path, writeDraft, publish: () => cli('publish', drafts, ...flags).split(' ').at(-1) };
}

test('managed CLI serves only published blueprints and preserves live records across rollback', async t => {
  const w = await workspace(t);
  const first = w.publish();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(w.publish(), first, 'publishing identical content is idempotent');
  const child = spawn(process.execPath, ['src/cli.mjs', 'serve', ...w.flags, '--data-dir', w.data, '--port', '0'],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit'); child.kill(); await closed;
    }
  });
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Managed server did not start')), 5000);
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (found) { clearTimeout(timer); resolve(found[0]); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Managed server exited: ' + code)); });
  });
  const page = async () => {
    const response = await fetch(base + '/release-desk');
    assert.equal(response.status, 200);
    return response.text();
  };
  const submit = async text => {
    const response = await fetch(base + '/release-desk/requests', {
      method: 'POST', redirect: 'manual', body: new URLSearchParams({ text }), headers: { origin: base }
    });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('x-sintheto-request-id'), null);
  };
  await submit('Tripod before release');
  const draft = structuredClone(blueprint);
  draft.title = 'Revised Release Desk';
  draft.blocks[0].heading = 'Revised release welcome';
  await w.writeDraft(draft);
  assert.match(await page(), /Original release welcome/);
  const second = w.publish();
  assert.notEqual(first, second);
  assert.match(await page(), /Revised release welcome/);
  assert.match(await page(), /Tripod before release/);
  await submit('Projector after release');
  await rm(w.path);
  assert.match(await page(), /Revised release welcome/);
  assert.equal(cli('rollback', first, ...w.flags), 'Active release: ' + first);
  const rolledBack = await page();
  assert.match(rolledBack, /Original release welcome/);
  assert.match(rolledBack, /Tripod before release/);
  assert.match(rolledBack, /Projector after release/);
  const status = JSON.parse(cli('releases', ...w.flags));
  assert.equal(status.active, first);
  assert.deepEqual(status.releases.map(row => row.id), [first, second]);
  assert.ok(status.releases[0].pin.capabilities.some(row => row.type === 'workflow' && row.version));
  assert.deepEqual(status.operations.map(({ type, release, previous }) => [type, release, previous]), [
    ['publish', first, null], ['publish', second, first], ['rollback', first, second]
  ]);
  assert.ok(status.operations.every(event => event.operator && !Number.isNaN(Date.parse(event.at))));
  const log = await readFile(join(w.data, 'actions.audit.jsonl'), 'utf8');
  assert.doesNotMatch(log, /Tripod|Projector|synthetic/);
  const actions = log.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(actions.map(({ type, actor, app, action, release, definition }) => [type, actor, app, action, release, definition]),
    status.releases.map(({ id, summary }) => ['action.completed', null, 'release-desk', 'requests', id, summary[0].definition]));
  assert.deepEqual(status.releases[0].summary[0].workflows, [{ id: 'requests', access: null, states: ['submitted', 'approved'] }]);
});

test('invalid, incompatible, or mismatched releases leave the active snapshot intact', async t => {
  const w = await workspace(t);
  const first = w.publish();
  const changed = structuredClone(blueprint);
  changed.blocks[1].states[1].id = 'closed';
  changed.blocks[1].states[0].next = ['closed'];
  await w.writeDraft(changed);
  assert.match(run('publish', w.drafts, ...w.flags).stderr, /compatible data contract/);
  await w.writeDraft({ ...blueprint, blocks: [{ type: 'missing' }] });
  assert.match(run('publish', w.drafts, ...w.flags).stderr, /Release validation failed/);
  assert.match(run('rollback', 'f'.repeat(64), ...w.flags).stderr, /not found/);
  assert.match(run('rollback', first, ...w.flags, '--mock-catalog').stderr, /capability pin does not match/);
  assert.match(run('serve', ...w.flags, '--mock-catalog').stderr, /capability pin does not match/);
  const file = join(w.directory, 'releases.json');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).active, first);
  await writeFile(join(w.directory, '.release-lock'), '');
  assert.match(run('rollback', first, ...w.flags).stderr, /Another release operation/);
  const ledger = JSON.parse(await readFile(file, 'utf8'));
  ledger.releases[0].definitions[0].title = 'Unverified edit';
  await writeFile(file, JSON.stringify(ledger));
  assert.match(run('serve', ...w.flags).stderr, /fingerprint check/);
});

test('release cache serves a verified snapshot and fails closed if the current ledger changes', async t => {
  const { createBuiltinRegistry } = await import('../src/capabilities/builtins.mjs');
  const { releaseDefinitions } = await import('../src/releases.mjs');
  const w = await workspace(t);
  const first = w.publish();
  const getDefinitions = releaseDefinitions({ directory: w.directory, registry: createBuiltinRegistry() });
  const initial = await getDefinitions();
  assert.strictEqual(await getDefinitions(), initial);
  const revised = { ...blueprint, title: 'A second release' };
  await w.writeDraft(revised);
  const second = w.publish();
  assert.notEqual(first, second);
  const latest = await getDefinitions();
  assert.equal(latest.releaseId, second);
  assert.notStrictEqual(latest, initial);
  const file = join(w.directory, 'releases.json');
  const before = await readFile(file, 'utf8');
  // Same-size replacement invalidates the warm snapshot too.
  const tampered = before.replace('A second release', 'A broken release');
  assert.equal(tampered.length, before.length);
  await writeFile(file, tampered);
  await assert.rejects(getDefinitions(), /fingerprint check/);
  await writeFile(file, before);
  assert.equal((await getDefinitions()).releaseId, second);
  cli('rollback', first, ...w.flags);
  assert.equal((await getDefinitions()).releaseId, first);
  await rm(file);
  await assert.rejects(getDefinitions(), /No release is published/);
});

test('reviewed release mode pins the staged snapshot and separates review from activation', async t => {
  const { createBuiltinRegistry } = await import('../src/capabilities/builtins.mjs');
  const { approveRelease, releaseDefinitions, releaseStatus, stageRelease } = await import('../src/releases.mjs');
  const w = await workspace(t);
  const registry = createBuiltinRegistry();
  const opts = { directory: w.directory, registry };
  const prepare = () => ({ uid: 101, username: 'draft-operator' });
  const sameId = () => ({ uid: 101, username: 'different-display-name' });
  const review = () => ({ uid: 102, username: 'release-reviewer' });
  const load = releaseDefinitions(opts);

  const first = await stageRelease({ ...opts, drafts: w.drafts, resolveOperator: prepare });
  assert.equal((await releaseStatus(w.directory)).active, null);
  assert.match(first.release, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.checks, ['Blueprint validation', 'Runtime capability pin']);
  assert.equal(first.summary[0].app, 'release-desk');
  await assert.rejects(load(), /Approve the staged release first/);
  assert.match(run('publish', w.drafts, ...w.flags).stderr, /requires a separate review/);
  await assert.rejects(approveRelease({ ...opts, reviewId: first.id, resolveOperator: sameId }), /different host account/);
  await assert.rejects(approveRelease({ ...opts, reviewId: first.id, resolveOperator: () => ({ username: 'guest' }) }),
    /trusted host account/);

  await w.writeDraft({ ...blueprint, title: 'Changed after staging' });
  const activated = await approveRelease({ ...opts, reviewId: first.id, resolveOperator: review });
  assert.equal(activated, first.release);
  assert.equal((await load()).apps.get(blueprint.id).title, blueprint.title);
  await assert.rejects(approveRelease({ ...opts, reviewId: first.id, resolveOperator: review }), /no longer current/);

  const skipped = await stageRelease({ ...opts, drafts: w.drafts, resolveOperator: prepare });
  await w.writeDraft({ ...blueprint, title: 'Reviewed second release' });
  const second = await stageRelease({ ...opts, drafts: w.drafts, resolveOperator: prepare });
  assert.ok(second.checks.includes('Managed data contract compatibility'));
  await assert.rejects(approveRelease({ ...opts, reviewId: skipped.id, resolveOperator: review }), /no longer current/);
  assert.equal((await load()).releaseId, first.release);
  await approveRelease({ ...opts, reviewId: second.id, resolveOperator: review });
  assert.equal((await load()).apps.get(blueprint.id).title, 'Reviewed second release');
  assert.match(run('rollback', first.release, ...w.flags).stderr, /requires a separate review/);
  const rollback = await stageRelease({ ...opts, rollbackId: first.release, resolveOperator: prepare });
  assert.equal((await load()).releaseId, second.release);
  assert.equal(await approveRelease({ ...opts, reviewId: rollback.id, resolveOperator: review }), first.release);

  const status = await releaseStatus(w.directory);
  assert.equal(status.pendingReview, null);
  const events = status.operations;
  assert.deepEqual(events.map(event => event.type), ['stage-publish', 'publish', 'stage-publish', 'stage-publish',
    'publish', 'stage-rollback', 'rollback']);
  assert.equal(events[3].review.supersedes, skipped.id);
  assert.deepEqual(events[4].review, { id: second.id, preparedBy: prepare(),
    preparedAt: second.preparedAt, approver: review() });
  assert.equal(events[4].release, second.release);
  assert.equal(events[4].previous, first.release);
  assert.doesNotMatch(JSON.stringify(status), /Submit an equipment request/);
});

test('CLI staging records the effective account and denies self-approval or tampered snapshots', async t => {
  if (process.platform === 'win32') return t.skip('Unix-like numeric account IDs required');
  const w = await workspace(t);
  const first = JSON.parse(cli('stage', w.drafts, ...w.flags));
  assert.ok(Number.isSafeInteger(first.preparedBy.uid));
  assert.match(run('approve', first.id, ...w.flags).stderr, /different host account/);
  assert.notEqual(run('approve', first.id, ...w.flags, '--operator', 'replacement').status, 0);
  const ledgerPath = join(w.directory, 'releases.json');
  const bytes = await readFile(ledgerPath, 'utf8');
  const broken = JSON.parse(bytes);
  broken.pending.target.definitions[0].title = 'Different from reviewed snapshot';
  await writeFile(ledgerPath, JSON.stringify(broken));
  assert.match(run('releases', ...w.flags).stderr, /Invalid pending release review/);
});

test('action trace identifies the exact reviewed activation even when rollback repeats a release digest', async t => {
  const { createAppServer, createBuiltinRegistry, createFileStorage, approveRelease,
    releaseDefinitions, releaseStatus, stageRelease, traceReleaseAction } = await import('../src/index.mjs');
  const { createLocalAudit } = await import('../src/audit.mjs');
  const w = await workspace(t);
  const registry = createBuiltinRegistry();
  const storage = createFileStorage(w.data);
  const opts = { directory: w.directory, registry, storage };
  const prepare = () => ({ uid: 800, username: 'preparer' });
  const approve = () => ({ uid: 801, username: 'approver' });
  async function deploy(input) {
    const staged = await stageRelease({ ...opts, ...input, resolveOperator: prepare });
    await approveRelease({ ...opts, reviewId: staged.id, resolveOperator: approve });
    return staged;
  }
  const first = await deploy({ drafts: w.drafts });
  const getDefinitions = releaseDefinitions(opts);
  const original = await getDefinitions();
  const log = createLocalAudit(w.data);
  const received = [];
  const server = createAppServer({ registry, storage, getDefinitions, requireIdentity: true,
    authenticate: req => req.headers.cookie === 'session=FictionalSessionSecret' ? { id: 'verified-fixture-actor', roles: ['member'] } : null,
    onDiagnostic() {}, writeAudit: event => { log(event); received.push(event); } });
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const host = 'http://127.0.0.1:' + server.address().port;
  const submit = async text => {
    const res = await fetch(host + '/release-desk/requests', {
      method: 'POST', redirect: 'manual', body: new URLSearchParams({ text }),
      headers: { origin: host, cookie: 'session=FictionalSessionSecret' }
    });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('x-sintheto-request-id'), received.at(-1).requestId);
  };
  await submit('First confidential fixture value');
  await w.writeDraft({ ...blueprint, title: 'Second reviewed content revision' });
  await deploy({ drafts: w.drafts });
  const rollback = await deploy({ rollbackId: first.release });
  await submit('Second confidential fixture value');

  assert.equal(received.length, 2);
  assert.equal(received[0].activation, original.activationId);
  assert.notEqual(received[1].activation, original.activationId);
  assert.equal(received[0].release, received[1].release);
  assert.equal(received[0].definition, received[1].definition);
  assert.notEqual(received[0].eventId, received[1].eventId);
  const ledger = await releaseStatus(w.directory);
  for (const [i, expected] of [[0, first], [1, rollback]]) {
    const event = received[i];
    const result = JSON.parse(cli('trace-action', event.eventId, ...w.flags, '--data-dir', w.data));
    assert.equal(result.event.actor, 'verified-fixture-actor');
    assert.equal(result.event.requestId, event.requestId);
    assert.equal(result.deployment.activation, event.activation);
    assert.equal(result.deployment.review.id, expected.id);
    assert.deepEqual(result.deployment.review.preparedBy, prepare());
    assert.deepEqual(result.deployment.review.approver, approve());
    assert.deepEqual(result.deployment.checks, expected.checks);
    assert.deepEqual(result.summary, ledger.releases[0].summary[0]);
    assert.doesNotMatch(JSON.stringify(result), /confidential fixture|FictionalSessionSecret|Submit an equipment request/);
  }
  assert.equal((await traceReleaseAction(w.directory, { ...received[0], activation: null })).deployment, null);
  await assert.rejects(traceReleaseAction(w.directory, { ...received[0], definition: 'f'.repeat(64) }), /blueprint fingerprint/);
  await assert.rejects(traceReleaseAction(w.directory, { ...received[0], activation: '11111111-1111-1111-1111-111111111111' }), /release activation/);
  assert.match(run('trace-action', '11111111-1111-1111-1111-111111111111', ...w.flags, '--data-dir', w.data).stderr, /not found/);
  log(received[0]);
  assert.match(run('trace-action', received[0].eventId, ...w.flags, '--data-dir', w.data).stderr, /not unique/);
});
