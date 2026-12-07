import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProductionAudit } from '../src/audit.mjs';
import { createConnectionStore } from '../src/connections.mjs';
import {
  dataGovernancePolicy,
  deleteSubjectData,
  exportSubjectData,
  rotateConnectionSecret
} from '../src/data-governance.mjs';
import { createFileStorage } from '../src/storage.mjs';

test('data governance policy exports, deletes subject records auditablely, and rotates secrets safely', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sintheto-gov-'));
  const dataDir = join(dir, 'data');
  const auditDir = join(dir, 'audit');
  const connDir = join(dir, 'conn');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  assert.equal(dataGovernancePolicy.dependencyPolicy.includes('Zero third-party'), true);
  assert.ok(dataGovernancePolicy.excludedDataWithoutDedicatedControls.includes('payment-card-numbers-pci'));

  const storage = createFileStorage(dataDir);
  storage.save('entity', 'directory', 'people', [
    { id: 'p-1', values: { email: 'pat@acme.test', name: 'Pat Lee' } },
    { id: 'p-2', values: { email: 'sam@acme.test', name: 'Sam Kim' } }
  ]);
  storage.save('workflow', 'directory', 'requests', [
    { id: 'w-1', createdBy: 'pat@acme.test', text: 'Badge replacement', state: 'open' },
    { id: 'w-2', createdBy: 'sam@acme.test', text: 'Desk chair', state: 'open' }
  ]);

  // 1. Export subject data across entities & workflows.
  const exported = exportSubjectData({
    storage,
    appId: 'directory',
    entities: ['people'],
    workflows: ['requests'],
    match: row => row.values?.email === 'pat@acme.test' || row.createdBy === 'pat@acme.test'
  });
  assert.equal(exported.counts.total, 2);
  assert.equal(exported.records.entities.people[0].id, 'p-1');
  assert.equal(exported.records.workflows.requests[0].id, 'w-1');

  // 2. Auditable deletion removes subject entity record without leaking deleted PII to audit log.
  const audit = createProductionAudit({ directory: auditDir, signingSecret: 'gov-audit-secret' });
  const delResult = deleteSubjectData({
    storage,
    appId: 'directory',
    scope: 'entity',
    collectionId: 'people',
    recordId: 'p-1',
    actor: 'dpo-alice',
    audit
  });
  assert.equal(delResult.deleted, true);
  assert.equal(delResult.verifiedRemoved, true);
  assert.equal(storage.read('entity', 'directory', 'people').length, 1);

  // 3. Rotate connection secret and verify old secret stops resolving while audit omits raw secret text.
  const connStore = createConnectionStore({ directory: connDir, secretKey: 'vault-key-123456' });
  const scope = { workspaceId: 'acme', appId: 'directory', environment: 'production', connectorId: 'erp' };
  connStore.connect({
    ...scope,
    endpoint: 'https://erp.acme.test/api',
    secret: 'old-token-1111',
    ownerRole: 'sec-ops'
  });
  const rotated = await rotateConnectionSecret({
    connectionStore: connStore,
    scope,
    newSecret: 'fresh-rotated-secret-9999',
    probe: ({ headers }) => ({ status: headers.authorization === 'Bearer fresh-rotated-secret-9999' ? 200 : 401 }),
    actor: 'sec-alice',
    audit
  });
  assert.equal(rotated.ok, true);
  assert.equal(rotated.connection.keyHint, '••••9999');
  assert.equal(connStore.resolveForExecution(scope).headers.authorization, 'Bearer fresh-rotated-secret-9999');

  const auditText = readFileSync(join(auditDir, 'production.audit.jsonl'), 'utf8');
  assert.ok(!auditText.includes('Pat Lee'));
  assert.ok(!auditText.includes('pat@acme.test'));
  assert.ok(!auditText.includes('fresh-rotated-secret-9999'));
  assert.equal(audit.verifyChain().ok, true);
  assert.equal(audit.readEntries().length, 2);
});
