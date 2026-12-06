import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { exportCatalog } from '../src/catalog.mjs';
import { createPreviewTargetCheck } from '../src/preview-target.mjs';
import { createDraftPreviewServer } from '../src/preview.mjs';
import { loadStarterBlueprint } from '../src/starter-templates.mjs';

const cli = new URL('../src/cli.mjs', import.meta.url).pathname;
const loadNorthline = async () => JSON.parse(await readFile(new URL('../apps/northline.json', import.meta.url), 'utf8'));

test('target check reports only used capabilities and distinguishes unknown and missing roles', async () => {
  const registry = createBuiltinRegistry();
  const catalog = exportCatalog(registry);
  const draft = await loadNorthline();
  const clean = createPreviewTargetCheck({ catalog }, registry);
  assert.deepEqual(clean(draft).issues, []);

  const edited = structuredClone(catalog);
  edited.capabilities = edited.capabilities.filter(entry => entry.type !== 'workflow-intake' && entry.type !== 'entity-form');
  edited.capabilities.find(entry => entry.type === 'workflow').version = '0.0.2';
  const check = createPreviewTargetCheck({ catalog: edited }, registry);
  const report = check(draft);
  assert.equal(report.issues.length, 2);
  assert.ok(report.issues.some(issue => issue.label === 'workflow-intake · intake' && /Enable it on the target/.test(issue.reason)));
  assert.ok(report.issues.some(issue => issue.label === 'workflow · requests' && /Provider or version differs/.test(issue.reason)));

  const broken = structuredClone(catalog);
  const root = broken.capabilities.find(entry => entry.type === 'workflow').schemaRef.split('/').at(-1);
  broken.schema.$defs[root].properties.pageSize.maximum = 20;
  assert.match(createPreviewTargetCheck({ catalog: broken }, registry)(draft).issues[0].reason, /schema differs/);
  const unresolved = structuredClone(catalog);
  unresolved.capabilities.find(entry => entry.type === 'workflow').signature = 'runtime-only';
  assert.match(createPreviewTargetCheck({ catalog: unresolved }, registry)(draft).issues[0].reason, /does not declare a schema/);

  const protectedDraft = await loadStarterBlueprint('admin-operations');
  assert.ok(clean(protectedDraft).issues.some(item => item.label === 'Roles not checked'));
  const withRoles = createPreviewTargetCheck({ catalog, roles: ['requester'] }, registry);
  assert.ok(withRoles(protectedDraft).issues.some(item => /Not listed by the target: reviewer/.test(item.reason)));
  assert.deepEqual(createPreviewTargetCheck({ catalog, roles: ['requester', 'reviewer'] }, registry)(protectedDraft).issues, []);
  assert.throws(() => createPreviewTargetCheck({ catalog, roles: ['reviewer', 'reviewer'] }, registry), /distinct lowercase/);
  assert.throws(() => createDraftPreviewServer({ draft, target: { catalog: {} } }), /valid version 1 Sintheto target catalog/);
});

test('a CLI target mismatch appears in Studio review without changing the running preview', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'sintheto-target-'));
  const draftFile = join(temp, 'draft.json');
  const targetFile = join(temp, 'target.json');
  const rolesFile = join(temp, 'roles.json');
  const catalog = exportCatalog(createBuiltinRegistry());
  catalog.capabilities = catalog.capabilities.filter(entry => entry.type !== 'workflow-intake');
  catalog.runtimeVersion = '<release target>';
  await writeFile(draftFile, JSON.stringify(await loadNorthline()));
  await writeFile(targetFile, JSON.stringify(catalog));
  await writeFile(rolesFile, '[]');
  const child = spawn(process.execPath, [cli, 'studio', '--port', '0',
    '--target-catalog', targetFile, '--target-roles', rolesFile], { cwd: temp, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit'); child.kill(); await exit;
    }
    await rm(temp, { recursive: true, force: true });
  });
  const origin = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Studio startup timed out')), 5000);
    child.stdout.on('data', chunk => {
      output += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0];
      if (found) { clearTimeout(timer); resolve(found); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Studio exited: ' + code)); });
  });
  const studio = '/__sintheto/studio';
  const applied = await fetch(origin + studio + '/template', { method: 'POST', redirect: 'manual', headers: { origin },
    body: new URLSearchParams({ revision: '0', template: 'purchase-approvals' }) });
  assert.equal(applied.status, 303);
  const response = await fetch(origin + '/__sintheto/preview');
  assert.equal(response.status, 200);
  const review = await response.text();
  assert.match(review, /Release target check · 1 issue/);
  assert.match(review, /runtime &lt;release target&gt;/);
  assert.match(review, /workflow-intake · intake[\s\S]*Enable it on the target/);
  assert.match(await (await fetch(origin + '/northline/intake')).text(), /Submit and view request/);
  assert.deepEqual(await (await fetch(origin + studio + '/export')).json(), JSON.parse(await readFile(draftFile, 'utf8')));
});
