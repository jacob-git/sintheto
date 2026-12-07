import { id, text } from './validation.mjs';

export const dataGovernancePolicy = Object.freeze({
  policyVersion: '1.0.0',
  supportedDataTypes: Object.freeze([
    'operational-text',
    'numeric-and-currency-usd-eur-gbp',
    'boolean-flags',
    'calendar-dates-and-hhmm-times',
    'typed-record-references',
    'workflow-states-and-audit-timelines'
  ]),
  excludedDataWithoutDedicatedControls: Object.freeze([
    'payment-card-numbers-pci',
    'clinical-health-records-phi',
    'unencrypted-government-id-numbers',
    'raw-external-credentials-in-blueprints-or-records'
  ]),
  retention: Object.freeze({
    activeRecords: 'Retained until explicitly archived or deleted by an operator.',
    productionAuditDays: 90,
    backupSnapshotsDays: 30,
    hostSessionMaxSeconds: 86_400
  }),
  storageLocations: Object.freeze({
    blueprints: './apps or --release-dir (releases.json)',
    workflows: '--data-dir/<app>.<workflow>.json',
    entities: '--data-dir/entities/<app>.<entity>.json',
    receipts: '--data-dir/receipts/<app>.<workflow>.<jobId>.json',
    connections: '<connectionDir>/connections.json (metadata) + secrets.json (AES-256-GCM encrypted)',
    auditLogs: '<auditDir>/production.audit.jsonl (+ production.audit.archive.*.jsonl)'
  }),
  dependencyPolicy: 'Zero third-party runtime dependencies; Node.js >= 22 standard library and explicit first-party host capabilities only.',
  incidentResponse: Object.freeze({
    vulnerabilityAckTargetHours: 24,
    credentialRevocationSlaMinutes: 15,
    backupRestoreRtoMinutes: 30
  })
});

export function exportSubjectData({ storage, appId, entities = [], workflows = [], match }) {
  id(appId, 'governance appId');
  if (!storage || typeof storage.read !== 'function') throw new TypeError('exportSubjectData requires a storage instance.');
  if (typeof match !== 'function') throw new TypeError('exportSubjectData requires a match(record) predicate.');

  const entityRecords = {};
  let totalEntityMatches = 0;
  for (const entityId of entities) {
    id(entityId, 'governance entityId');
    const matches = storage.read('entity', appId, entityId).filter(record => match(record, { scope: 'entity', collection: entityId }));
    if (matches.length) {
      entityRecords[entityId] = structuredClone(matches);
      totalEntityMatches += matches.length;
    }
  }

  const workflowRecords = {};
  let totalWorkflowMatches = 0;
  for (const workflowId of workflows) {
    id(workflowId, 'governance workflowId');
    const matches = storage.read('workflow', appId, workflowId).filter(record => match(record, { scope: 'workflow', collection: workflowId }));
    if (matches.length) {
      workflowRecords[workflowId] = structuredClone(matches);
      totalWorkflowMatches += matches.length;
    }
  }

  return Object.freeze({
    exportedAt: new Date().toISOString(),
    appId,
    counts: Object.freeze({
      entities: totalEntityMatches,
      workflows: totalWorkflowMatches,
      total: totalEntityMatches + totalWorkflowMatches
    }),
    records: Object.freeze({
      entities: entityRecords,
      workflows: workflowRecords
    })
  });
}

export function deleteSubjectData({
  storage,
  appId,
  scope = 'entity',
  collectionId,
  recordId,
  actor = 'operator',
  audit = null
} = {}) {
  id(appId, 'governance appId');
  if (!['entity', 'workflow'].includes(scope)) throw new Error('Unsupported governance scope: ' + scope);
  id(collectionId, 'governance collectionId');
  text(String(recordId ?? ''), 'governance recordId', 128);
  text(actor, 'governance actor', 120);
  if (!storage || typeof storage.read !== 'function' || typeof storage.save !== 'function') {
    throw new TypeError('deleteSubjectData requires a writable storage instance.');
  }

  const rows = storage.read(scope, appId, collectionId);
  const remaining = rows.filter(row => row.id !== recordId);
  const deleted = rows.length - remaining.length;
  if (deleted > 0) {
    storage.save(scope, appId, collectionId, remaining);
  }
  const verifiedRemaining = storage.read(scope, appId, collectionId).some(row => row.id === recordId);

  if (audit?.record) {
    audit.record({
      eventType: 'governance.record-deleted',
      actor,
      appId,
      action: scope + '.' + collectionId + '.delete',
      recordId: String(recordId),
      checksPassed: [verifiedRemaining ? 'deletion-incomplete' : 'verified-removed']
    });
  }

  return Object.freeze({
    deleted: deleted > 0,
    deletedCount: deleted,
    verifiedRemoved: !verifiedRemaining
  });
}

export async function rotateConnectionSecret({
  connectionStore,
  scope,
  newSecret,
  probe,
  actor = 'operator',
  audit = null
} = {}) {
  if (!connectionStore || typeof connectionStore.reconnect !== 'function' || typeof connectionStore.testConnection !== 'function') {
    throw new TypeError('rotateConnectionSecret requires a connectionStore.');
  }
  text(actor, 'rotation actor', 120);
  text(newSecret, 'newSecret', 500);

  connectionStore.reconnect(scope, { secret: newSecret });
  const testResult = await connectionStore.testConnection(scope, { probe });

  if (audit?.record) {
    audit.record({
      eventType: testResult.ok ? 'governance.secret-rotated' : 'governance.secret-rotation-failed',
      actor,
      appId: scope.appId,
      action: scope.connectorId + '.rotate-secret',
      checksPassed: testResult.ok ? ['connection-verified'] : ['verification-failed']
    });
  }

  return Object.freeze({
    ok: testResult.ok,
    status: testResult.status,
    message: testResult.message,
    connection: testResult.connection
  });
}
