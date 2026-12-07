import { randomUUID } from 'node:crypto';
import { entityCollection, isArchived } from './entities.mjs';
import { fingerprint } from './fingerprint.mjs';
import { referenceInputLimit } from './form-limits.mjs';
import { assessReleaseData } from './release-data.mjs';

const operations = new Set(['archive', 'restore']);
export const entityMaintenanceLimits = Object.freeze({ maxRows: 50_000, maxBytes: 16 * 1024 * 1024 });

// Run against a stopped single-writer store and its active definition.
// Both operations keep the ID and values, and rotate the edit revision.
export function maintainEntityRecord({ storage, app, registry, action, entityId, recordId, expectedDigest, scope, now = Date.now }) {
  if (!operations.has(action) || !entityCollection(app).has(entityId) ||
    typeof recordId !== 'string' || !recordId.trim() || recordId.length > referenceInputLimit) {
    throw new TypeError('Choose an archive or restore operation for a declared entity and record ID.');
  }
  const original = storage.read('entity', app.id, entityId);
  if (!Array.isArray(original)) throw new Error('Invalid entity collection.');
  const matches = original.filter(record => record?.id === recordId);
  if (matches.length !== 1) throw new Error('Expected one record with that ID.');
  const [record] = matches;
  if (isArchived(record) !== (action === 'restore')) {
    throw new Error(action === 'archive' ? 'This record is already archived.' : 'This record is not archived.');
  }
  const next = original.map(row => {
    if (row !== record) return row;
    const { archivedAt, ...values } = row;
    return action === 'archive' ? { ...values, archivedAt: new Date(now()).toISOString() } : values;
  });

  const after = new Map([[app.id, app]]);
  const assessment = assessReleaseData({ after, registry, storage: {
    read: (kind, appId, collection) => kind === 'entity' && appId === app.id && collection === entityId ?
      next : storage.read(kind, appId, collection)
  } });
  const digest = fingerprint({ scope, action, app, entityId, recordId, original });
  const report = { action, app: app.id, entity: entityId, digest, applied: false, blocked: Boolean(assessment.issues), ...assessment };
  // A changed outgoing target or new inbound link is found by the fresh
  // scan above, even when the selected collection didn't change.
  if (report.blocked || expectedDigest === undefined) return report;
  if (expectedDigest !== digest) throw new Error('The entity collection or definition changed. Run the dry run again.');
  const rows = next.map(row => row.id === recordId ? { ...row, revision: randomUUID() } : row);
  storage.save('entity', app.id, entityId, rows);
  return { ...report, applied: true };
}
