import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry, createMcpServer, splitBlueprint } from '../src/index.mjs';

function northlineThresholdRemix(base, threshold) {
  const edited = structuredClone(base);
  const requestsPage = edited.pages.find(page => page.id === 'requests');
  const workflow = requestsPage.blocks.find(block => block.type === 'workflow');
  const branchRule = workflow.events.created.find(rule => rule.type === 'if');
  branchRule.when.value = threshold;
  return edited;
}

test('MCP JSON-RPC lifecycle negotiates versions, handles notifications silently, and reports protocol errors', async t => {
  const server = createMcpServer();
  t.after(() => server.close());

  const init = await server.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', clientInfo: { name: 'test-client', version: '1.0' } }
  });
  assert.equal(init.id, 1);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'sintheto');
  assert.ok(init.result.capabilities.tools);
  assert.ok(init.result.capabilities.resources);
  assert.ok(init.result.capabilities.prompts);

  const fallbackInit = await server.handleMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'initialize',
    params: { protocolVersion: '1999-01-01' }
  });
  assert.equal(fallbackInit.result.protocolVersion, '2025-03-26');

  assert.equal(await server.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(await server.handleMessage({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 9 } }), null);

  assert.deepEqual((await server.handleMessage({ jsonrpc: '2.0', id: 3, method: 'ping' })).result, {});

  const parseErr = await server.handleMessage('{not valid json');
  assert.equal(parseErr.error.code, -32700);
  assert.equal(parseErr.id, null);

  const unknownMethod = await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'unknown/method' });
  assert.equal(unknownMethod.error.code, -32601);

  const badToolCall = await server.handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'no_such_tool' } });
  assert.equal(badToolCall.error.code, -32602);
});

test('MCP lists and serves tools, resources, and prompts', async t => {
  const server = createMcpServer();
  t.after(() => server.close());

  const tools = (await server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools;
  assert.equal(tools.length, 12);
  assert.ok(tools.every(tool => tool.name && tool.inputSchema && tool.annotations));

  const resources = (await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'resources/list' })).result.resources;
  assert.deepEqual(resources.map(item => item.uri), [
    'sintheto://catalog',
    'sintheto://starters',
    'sintheto://schema/app-v1'
  ]);

  const catalogRes = await server.handleMessage({
    jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'sintheto://catalog' }
  });
  const parsedCatalog = JSON.parse(catalogRes.result.contents[0].text);
  assert.ok(Array.isArray(parsedCatalog.capabilities));

  const startersRes = await server.handleMessage({
    jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'sintheto://starters' }
  });
  const parsedStarters = JSON.parse(startersRes.result.contents[0].text);
  assert.ok(parsedStarters.length >= 8);

  const schemaRes = await server.handleMessage({
    jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri: 'sintheto://schema/app-v1' }
  });
  const parsedSchema = JSON.parse(schemaRes.result.contents[0].text);
  assert.ok(parsedSchema.$schema || parsedSchema.properties);

  const missingRes = await server.handleMessage({
    jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'sintheto://missing' }
  });
  assert.equal(missingRes.error.code, -32002);

  const prompts = (await server.handleMessage({ jsonrpc: '2.0', id: 7, method: 'prompts/list' })).result.prompts;
  assert.deepEqual(prompts.map(item => item.name), ['create-sintheto-app', 'remix-sintheto-app']);

  const createPrompt = await server.handleMessage({
    jsonrpc: '2.0',
    id: 8,
    method: 'prompts/get',
    params: { name: 'create-sintheto-app', arguments: { goal: 'Track IT hardware repairs' } }
  });
  assert.match(createPrompt.result.messages[0].content.text, /sintheto_get_catalog/);

  const missingArgPrompt = await server.handleMessage({
    jsonrpc: '2.0',
    id: 9,
    method: 'prompts/get',
    params: { name: 'remix-sintheto-app', arguments: {} }
  });
  assert.equal(missingArgPrompt.error.code, -32602);
});

test('MCP catalog, starter, validation, diff, and workflow rehearsal tools catch errors and verify rules', async t => {
  const server = createMcpServer();
  t.after(() => server.close());

  const call = (name, args) => server.handleMessage({
    jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args }
  }).then(res => res.result);

  const catalog = await call('sintheto_get_catalog', {});
  assert.ok(catalog.structuredContent.capabilities.some(cap => cap.type === 'workflow'));

  const starters = await call('sintheto_list_starters', {});
  assert.ok(starters.structuredContent.starters.some(item => item.id === 'purchase-approvals'));

  const starter = await call('sintheto_get_starter', { starterId: 'purchase-approvals', includeFixtures: true });
  assert.equal(starter.isError, undefined);
  const northline = starter.structuredContent.definition;
  assert.equal(northline.id, 'northline');
  assert.ok(Array.isArray(starter.structuredContent.fixtures) && starter.structuredContent.fixtures.length > 0);

  const badStarter = await call('sintheto_get_starter', { starterId: 'nonexistent-starter' });
  assert.equal(badStarter.isError, true);
  assert.ok(badStarter.structuredContent.availableStarters.includes('purchase-approvals'));

  // Validate a fresh valid app.
  const freshValid = await call('sintheto_validate_blueprint', {
    definition: {
      version: 1,
      id: 'hello-desk',
      title: 'Hello Desk',
      blocks: [{ type: 'text', heading: 'Welcome', body: 'Ready' }]
    }
  });
  assert.equal(freshValid.structuredContent.valid, true);
  assert.equal(freshValid.structuredContent.appId, 'hello-desk');

  // Invalid blueprint reports exact path and code.
  const invalid = await call('sintheto_validate_blueprint', {
    definition: {
      version: 1,
      id: 'broken-desk',
      title: 'Broken Desk',
      blocks: [{ type: 'missing-capability', heading: 'Oops' }]
    }
  });
  assert.equal(invalid.structuredContent.valid, false);
  assert.equal(invalid.structuredContent.error.code, 'unsupported-capability');
  assert.equal(invalid.structuredContent.error.path, 'blocks[0].type');

  // Compatible remix ($5,000 -> $10,000).
  const remixed = northlineThresholdRemix(northline, 10000);
  const compatible = await call('sintheto_validate_blueprint', { definition: remixed, base: northline });
  assert.equal(compatible.structuredContent.valid, true);
  assert.equal(compatible.structuredContent.compatible, true);
  assert.equal(compatible.structuredContent.migrationRequired, false);
  assert.ok(compatible.structuredContent.diff.entries.some(entry => entry.after === '10000'));

  // Breaking edit removing a workflow state reports migrationRequired.
  const breaking = structuredClone(northline);
  const workflow = breaking.pages.find(p => p.id === 'requests').blocks.find(b => b.type === 'workflow');
  workflow.states = workflow.states.filter(s => s.id !== 'escalated-review');
  workflow.decisionActions = workflow.decisionActions.filter(a => a.from !== 'escalated-review');
  workflow.queuePriority = ['standard-review'];
  workflow.deadline.activeStates = ['standard-review'];
  workflow.events.created[2].then[0].state = 'standard-review';
  workflow.durable.approvalStates = ['standard-review'];
  breaking.pages.find(p => p.id === 'home').blocks[0].metrics = [
    { label: 'Requests in register', page: 'register' },
    { label: 'Approved spend', states: ['approved'], sum: 'amount', currency: 'USD', page: 'requests' }
  ];
  const diffBroken = await call('sintheto_diff_blueprint', { before: northline, after: breaking });
  assert.equal(diffBroken.structuredContent.compatible, false);
  assert.equal(diffBroken.structuredContent.migrationRequired, true);
  assert.equal(diffBroken.structuredContent.migration.subject, 'spend.escalated-review');

  // Auto-planned workflow rehearsal on Northline threshold change.
  const autoRehearsal = await call('sintheto_rehearse_workflow', {
    previous: northline,
    candidate: remixed
  });
  assert.equal(autoRehearsal.structuredContent.allMatched, true);
  assert.deepEqual(autoRehearsal.structuredContent.cases.map(item => [item.amount, item.expected]), [
    [9999, 'standard-review'],
    [10000, 'escalated-review']
  ]);
  assert.ok(autoRehearsal.structuredContent.results.every(item => item.matched && item.trace.length > 0));

  // Explicit rehearsal cases + invalid custom case check.
  const customRehearsal = await call('sintheto_rehearse_workflow', {
    candidate: remixed,
    cases: [{ workflow: 'spend', field: 'amount', amount: 12000, expected: 'escalated-review' }]
  });
  assert.equal(customRehearsal.structuredContent.allMatched, true);

  const badCase = await call('sintheto_rehearse_workflow', {
    candidate: remixed,
    cases: [{ workflow: 'spend', field: 'missing_field', amount: 100, expected: 'approved' }]
  });
  assert.equal(badCase.isError, true);
});

test('MCP preview starts a loopback server, hot-updates drafts, and stops cleanly', async t => {
  const server = createMcpServer();
  t.after(() => server.close());

  const call = (name, args) => server.handleMessage({
    jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args }
  }).then(res => res.result);

  const first = await call('sintheto_preview_blueprint', {
    definition: {
      version: 1,
      id: 'preview-desk',
      title: 'Preview Desk v1',
      blocks: [{ type: 'text', heading: 'First Pass', body: 'Initial body copy.' }]
    }
  });
  assert.equal(first.isError, undefined);
  assert.equal(first.structuredContent.updated, false);
  const { url, appUrl, port } = first.structuredContent;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/__sintheto\/preview$/);

  const previewHtml = await (await fetch(url)).text();
  assert.match(previewHtml, /Preview Desk v1/);
  const appHtml1 = await (await fetch(appUrl)).text();
  assert.match(appHtml1, /First Pass/);

  // Hot-update on the same port without recreating the listener.
  const second = await call('sintheto_preview_blueprint', {
    definition: {
      version: 1,
      id: 'preview-desk',
      title: 'Preview Desk v2',
      blocks: [{ type: 'text', heading: 'Updated Live', body: 'Updated body copy.' }]
    }
  });
  assert.equal(second.structuredContent.updated, true);
  assert.equal(second.structuredContent.port, port);

  const appHtml2 = await (await fetch(appUrl)).text();
  assert.match(appHtml2, /Updated Live/);

  const stopped = await call('sintheto_preview_blueprint', { stop: true });
  assert.deepEqual(stopped.structuredContent, { stopped: true });
  await assert.rejects(fetch(appUrl));
});

test('MCP workspace listing and saving enforce configuration, migration checks, and symlink guards', async t => {
  const readOnly = createMcpServer();
  t.after(() => readOnly.close());

  const noDirList = await readOnly.handleMessage({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sintheto_list_workspace_apps', arguments: {} }
  });
  assert.equal(noDirList.result.structuredContent.configured, false);

  const noDirSave = await readOnly.handleMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'sintheto_save_blueprint',
      arguments: {
        definition: { version: 1, id: 'a', title: 'A', blocks: [{ type: 'text', heading: 'A', body: 'A' }] }
      }
    }
  });
  assert.equal(noDirSave.result.isError, true);

  const appsDir = await mkdtemp(join(tmpdir(), 'sintheto-mcp-apps-'));
  const outsideFile = join(appsDir, '..', 'outside-target-' + Date.now() + '.json');
  t.after(async () => {
    await rm(outsideFile, { force: true });
    await rm(appsDir, { recursive: true, force: true });
  });

  const writable = createMcpServer({ appsDir });
  t.after(() => writable.close());

  const baseline = {
    version: 1,
    id: 'team-ops',
    title: 'Team Ops',
    blocks: [{
      type: 'workflow',
      id: 'work',
      heading: 'Work items',
      fieldLabel: 'Title',
      initial: 'open',
      states: [
        { id: 'open', label: 'Open', next: ['done'] },
        { id: 'done', label: 'Done' }
      ]
    }]
  };

  const saved = await writable.handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'sintheto_save_blueprint', arguments: { definition: baseline } }
  });
  assert.equal(saved.result.isError, undefined);
  assert.equal(saved.result.structuredContent.saved, true);
  assert.equal(saved.result.structuredContent.filename, 'team-ops.json');
  assert.equal(saved.result.structuredContent.replaced, false);

  const listed = await writable.handleMessage({
    jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'sintheto_list_workspace_apps', arguments: {} }
  });
  assert.equal(listed.result.structuredContent.apps.length, 1);
  assert.equal(listed.result.structuredContent.apps[0].id, 'team-ops');

  // Breaking state removal is blocked unless allowMigration is true.
  const breaking = structuredClone(baseline);
  breaking.blocks[0].states = [{ id: 'open', label: 'Open' }];
  const blocked = await writable.handleMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'sintheto_save_blueprint', arguments: { definition: breaking, expectedFingerprint: saved.result.structuredContent.fingerprint } }
  });
  assert.equal(blocked.result.isError, true);
  assert.equal(blocked.result.structuredContent.migrationRequired, true);

  const forced = await writable.handleMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'sintheto_save_blueprint', arguments: { definition: breaking, expectedFingerprint: saved.result.structuredContent.fingerprint, allowMigration: true } }
  });
  assert.equal(forced.result.isError, undefined);
  assert.equal(forced.result.structuredContent.replaced, true);

  // Reject saving onto a symlinked target.
  await writeFile(outsideFile, '{}');
  await symlink(outsideFile, join(appsDir, 'linked-app.json'));
  const symlinkSave = await writable.handleMessage({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: {
      name: 'sintheto_save_blueprint',
      arguments: {
        definition: {
          version: 1,
          id: 'linked-app',
          title: 'Linked',
          blocks: [{ type: 'text', heading: 'Hi', body: 'Test' }]
        }
      }
    }
  });
  assert.equal(symlinkSave.result.isError, true);
  assert.match(symlinkSave.result.structuredContent.error, /symbolic link/);
});

test('sintheto mcp CLI communicates cleanly over stdio and exits 0 when stdin closes', { timeout: 10_000 }, async t => {
  const appsDir = await mkdtemp(join(tmpdir(), 'sintheto-mcp-cli-'));
  t.after(() => rm(appsDir, { recursive: true, force: true }));

  const child = spawn(process.execPath, ['src/cli.mjs', 'mcp', '--apps-dir', appsDir], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });

  const candidate = {
    version: 1,
    id: 'stdio-desk',
    title: 'Stdio Desk',
    blocks: [{ type: 'text', heading: 'Ready', body: 'Created over MCP stdio.' }]
  };

  child.stdin.write(JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' }
  }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
  child.stdin.write(JSON.stringify({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'sintheto_validate_blueprint', arguments: { definition: candidate } }
  }) + '\n');
  child.stdin.write(JSON.stringify({
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'sintheto_save_blueprint', arguments: { definition: candidate } }
  }) + '\n');
  child.stdin.write(JSON.stringify({
    jsonrpc: '2.0', id: 5, method: 'tools/call',
    params: { name: 'sintheto_save_blueprint', arguments: { definition: { ...candidate, title: 'Implicit overwrite' } } }
  }) + '\n');
  child.stdin.end();

  const [code] = await new Promise((resolveExit, rejectExit) => {
    child.once('error', rejectExit);
    child.once('exit', (exitCode, signal) => resolveExit([exitCode, signal]));
  });

  assert.equal(code, 0, stderr);
  assert.equal(stderr, '');
  const lines = stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(lines.map(item => item.id), [1, 2, 3, 4, 5]);
  assert.equal(lines[0].result.serverInfo.name, 'sintheto');
  assert.equal(lines[1].result.tools.length, 12);
  assert.equal(lines[2].result.structuredContent.valid, true);
  assert.equal(lines[3].result.structuredContent.saved, true);
  assert.equal(lines[4].result.structuredContent.code, 'workspace-revision-conflict');

  const savedFile = JSON.parse(await readFile(join(appsDir, 'stdio-desk.json'), 'utf8'));
  assert.equal(savedFile.title, 'Stdio Desk');
});

test('MCP save requires the reviewed revision and protects edits made by another editor', async t => {
  const appsDir = await mkdtemp(join(tmpdir(), 'sintheto-mcp-revisions-'));
  const first = createMcpServer({ appsDir }), second = createMcpServer({ appsDir });
  t.after(async () => {
    await Promise.all([first.close(), second.close()]);
    await rm(appsDir, { recursive: true, force: true });
  });
  const baseline = {
    version: 1, id: 'fixture', title: 'Initial',
    blocks: [{ type: 'text', heading: 'Ready', body: 'Fictional blueprint.' }]
  };
  const save = (server, definition, options = {}) => server.handleMessage({
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'sintheto_save_blueprint', arguments: { definition, ...options } }
  }).then(message => message.result);
  const created = await save(first, baseline);
  assert.equal(created.structuredContent.replaced, false);
  const base = created.structuredContent.fingerprint;
  assert.equal((await save(first, { ...baseline, title: 'Unreviewed' })).structuredContent.code, 'workspace-revision-conflict');
  const newId = await save(first, { ...baseline, id: 'another' }, { expectedFingerprint: base });
  assert.equal(newId.structuredContent.code, 'workspace-revision-conflict');
  await assert.rejects(readFile(join(appsDir, 'another.json')), { code: 'ENOENT' });

  const versions = await Promise.all([
    save(first, { ...baseline, title: 'First reviewed edit' }, { expectedFingerprint: base }),
    save(second, { ...baseline, title: 'Second reviewed edit' }, { expectedFingerprint: base })
  ]);
  assert.equal(versions.filter(result => result.structuredContent.saved).length, 1);
  const blocked = versions.find(result => result.isError);
  assert.ok(['workspace-revision-conflict', 'workspace-save-busy'].includes(blocked.structuredContent.code));
  const winner = versions.find(result => result.structuredContent.saved).structuredContent;
  const file = join(appsDir, 'fixture.json');
  const actual = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(actual.title, winner.title);

  const stale = await save(first, { ...baseline, title: 'Stale forced save' },
    { expectedFingerprint: base, allowMigration: true });
  assert.equal(stale.structuredContent.code, 'workspace-revision-conflict');
  const protection = await save(first,
    { ...actual, access: { readRoles: ['staff'], writeRoles: ['staff'] } },
    { expectedFingerprint: winner.fingerprint, allowMigration: true });
  assert.match(protection.structuredContent.error, /cannot change.*access policy/);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), actual);
  const lock = join(appsDir, '.fixture.mcp-save.lock');
  await writeFile(lock, '', { flag: 'wx' });
  assert.equal((await save(second, actual, { expectedFingerprint: winner.fingerprint })).structuredContent.code, 'workspace-save-busy');
  assert.equal(await readFile(lock, 'utf8'), '');
  await rm(lock);
  const updated = await save(first, { ...actual, title: 'Freshly reviewed edit' }, { expectedFingerprint: winner.fingerprint });
  assert.equal(updated.structuredContent.title, 'Freshly reviewed edit');
});

test('MCP slice tools inspect and update single-file and folder-per-app blueprints safely', async t => {
  const appsDir = await mkdtemp(join(tmpdir(), 'sintheto-mcp-slices-'));
  t.after(() => rm(appsDir, { recursive: true, force: true }));

  const registry = createBuiltinRegistry();
  const northline = JSON.parse(await readFile('apps/northline.json', 'utf8'));
  const split = await splitBlueprint(northline, join(appsDir, 'northline'), { registry });

  const server = createMcpServer({ appsDir });
  t.after(() => server.close());
  const call = (name, args) => server.handleMessage({
    jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args }
  }).then(res => res.result);

  const list = await call('sintheto_list_workspace_apps', {});
  assert.equal(list.structuredContent.apps.length, 1);
  assert.equal(list.structuredContent.apps[0].layout, 'folder');

  const appMeta = await call('sintheto_get_workspace_app', { appId: 'northline' });
  assert.equal(appMeta.structuredContent.layout, 'folder');
  assert.equal(appMeta.structuredContent.fingerprint, split.fingerprint);
  assert.equal(appMeta.structuredContent.definition, undefined);

  const metaSlice = await call('sintheto_get_blueprint_slice', { appId: 'northline', section: 'meta' });
  assert.equal(metaSlice.structuredContent.slice.id, 'northline');
  assert.ok(metaSlice.structuredContent.slice.pageIds.includes('requests'));

  const pageSlice = await call('sintheto_get_blueprint_slice', { appId: 'northline', section: 'page', pageId: 'requests' });
  assert.equal(pageSlice.structuredContent.slice.id, 'requests');

  const wfSlice = await call('sintheto_get_blueprint_slice', { appId: 'northline', section: 'workflow', workflowId: 'spend' });
  assert.equal(wfSlice.structuredContent.slice.pageId, 'requests');

  // Whole-file overwrite is blocked for folder-layout apps so edits stay modular.
  const clobberBlocked = await call('sintheto_save_blueprint', { definition: northline });
  assert.equal(clobberBlocked.isError, true);
  assert.equal(clobberBlocked.structuredContent.code, 'workspace-folder-layout');

  // Stale fingerprint fails safely.
  const staleSlice = await call('sintheto_update_blueprint_slice', {
    appId: 'northline',
    expectedFingerprint: '0'.repeat(64),
    section: 'meta',
    value: { title: 'Should Not Apply' }
  });
  assert.equal(staleSlice.isError, true);
  assert.equal(staleSlice.structuredContent.code, 'workspace-revision-conflict');

  // Add Spanish translation slice cleanly -> creates only translations/es.json inside folder!
  const addEs = await call('sintheto_update_blueprint_slice', {
    appId: 'northline',
    expectedFingerprint: split.fingerprint,
    section: 'translations',
    locale: 'es',
    value: { 'Northline Spend Desk': 'Mesa de Compras Northline' }
  });
  assert.equal(addEs.isError, undefined);
  assert.equal(addEs.structuredContent.layout, 'folder');
  assert.deepEqual(addEs.structuredContent.updatedFiles, ['northline/translations/es.json']);

  const esSlice = await call('sintheto_get_blueprint_slice', { appId: 'northline', section: 'translations', locale: 'es' });
  assert.equal(esSlice.structuredContent.slice.entries['Northline Spend Desk'], 'Mesa de Compras Northline');

  // Update metadata slice on the folder app.
  const updateMeta = await call('sintheto_update_blueprint_slice', {
    appId: 'northline',
    expectedFingerprint: addEs.structuredContent.fingerprint,
    section: 'meta',
    value: { title: 'Northline Operations Desk' }
  });
  assert.equal(updateMeta.isError, undefined);
  assert.deepEqual(updateMeta.structuredContent.updatedFiles, ['northline/app.json']);
});
