import { isCalculated } from './entity-calculation.mjs';
import { validDeadline } from './workflow-deadline.mjs';
import { appPages, walkBlocks } from './application.mjs';
import { workflowTextLimit } from './form-limits.mjs';
import { isArchived, validEntityValue } from './entities.mjs';
import { workflowFields } from './workflow-fields.mjs';

const mapById = items => new Map(items.map(item => [item.id, item]));
const workflows = (app, registry) => mapById(app ? appPages(app)
  .flatMap(page => [...walkBlocks(page.blocks, registry)].map(({ block }) => block))
  .filter(block => block.type === 'workflow') : []);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const reportId = (value, index) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : 'row ' + (index + 1);

// Advice for a trusted operator, not a migration. Report IDs, never field
// values, free text, receipt messages, or credentials.
export function assessReleaseData({ before = new Map(), after, registry, storage }) {
  let collectionsRead = 0;
  const report = { scanned: { records: 0, pendingJobs: 0 }, affectedRecords: 0, issues: 0, examples: [] };
  function issue(code, scope, app, collection, record, field) {
    report.issues++;
    if (report.examples.length < 30) report.examples.push({ code, scope, app, collection,
      ...(record ? { record } : {}), ...(field ? { field } : {}) });
  }
  for (const appId of new Set([...before.keys(), ...after.keys()])) {
    const prior = before.get(appId), next = after.get(appId);
    const entities = mapById(next?.entities ?? []);
    const oldEntities = mapById(prior?.entities ?? []);
    const entityKeys = new Set([...(prior?.entities ?? []).map(entity => entity.id), ...entities.keys()]);
    const ids = new Map();
    const collections = new Map();
    const read = (scope, collection) => {
      if (++collectionsRead > 500 || report.scanned.records >= 100_000) {
        issue('inspection-capacity', scope, appId, collection);
        return [];
      }
      try {
        const rows = storage.read(scope, appId, collection);
        if (!Array.isArray(rows) || rows.length > 50_000) throw new Error('Invalid collection');
        if (report.scanned.records + rows.length > 100_000) {
          issue('inspection-capacity', scope, appId, collection);
          return [];
        }
        report.scanned.records += rows.length;
        return rows;
      } catch {
        issue('collection-unreadable', scope, appId, collection);
        return [];
      }
    };
    for (const key of entityKeys) {
      const rows = read('entity', key);
      collections.set(key, rows);
      ids.set(key, new Set(rows.filter(row => object(row) && !isArchived(row)).map(row => row.id)));
    }
    function inspect(scope, key, rows, block, visit) {
      const rowIds = new Set();
      const affected = new Set();
      rows.forEach((row, index) => {
        const name = reportId(row?.id, index);
        const add = (code, field, previous) => {
          issue(code, scope, appId, key, name, field);
          affected.add(index);
          if (previous !== undefined) affected.add(previous);
        };
        if (!object(row) || typeof row.id !== 'string' || !row.id || rowIds.has(row.id) ||
          (row.values !== undefined && !object(row.values))) {
          add('invalid-record');
          return;
        }
        rowIds.add(row.id);
        if (!block) add('removed-collection');
        visit(row, add, index);
      });
      report.affectedRecords += affected.size;
    }
    function checkFields(values, fields, add, archived = false) {
      const declared = new Set(fields.map(field => field.id));
      if (Object.keys(values).some(key => !declared.has(key))) add('undeclared-stored-field');
      for (const field of fields) {
        const present = Object.hasOwn(values, field.id);
        const value = values[field.id];
        if (isCalculated(field)) {
          if (present) add('stored-calculated-value', field.id);
          continue;
        }
        if (!present) {
          if (field.required && !Object.hasOwn(field, 'default')) add('required-field-missing', field.id);
          continue;
        }
        if (field.type === 'reference') {
          if (!entities.has(field.target) || typeof value !== 'string' || !value || (!archived && !ids.get(field.target)?.has(value))) add('broken-reference', field.id);
        } else if (!validEntityValue(field.type, value, field) ||
          (field.choices && !field.choices.includes(value)) || (field.maxLength && value.length > field.maxLength)) add('invalid-field-value', field.id);
      }
    }
    for (const [key, rows] of collections) {
      const entity = entities.get(key);
      const priorFields = mapById(oldEntities.get(key)?.fields ?? []);
      const unique = entity?.unique?.map(fields => ({ fields, seen: new Map() })) ?? [];
      inspect('entity', key, rows, entity, (row, add, index) => {
        if (!entity) return;
        const values = row.values ?? {};
        const archived = isArchived(row);
        if (archived && (typeof row.archivedAt !== 'string' || !Number.isFinite(Date.parse(row.archivedAt)) ||
          new Date(row.archivedAt).toISOString() !== row.archivedAt)) add('invalid-archive-date');
        checkFields(values, entity.fields, add, archived);
        for (const field of entity.fields) {
          const old = priorFields.get(field.id);
          if (old && Object.hasOwn(values, field.id) && (old.type === 'money' || field.type === 'money') &&
            (old.type !== field.type || old.currency !== field.currency || old.scale !== field.scale)) {
            add('money-definition-changed', field.id);
          }
        }
        for (const { fields, seen } of unique) {
          if (!fields.every(field => Object.hasOwn(values, field))) continue;
          const key = JSON.stringify(fields.map(field => values[field]));
          if (seen.has(key)) add('unique-conflict', fields.join('+'), seen.get(key));
          else seen.set(key, index);
        }
      });
    }
    const oldWorkflows = workflows(prior, registry);
    const nextWorkflows = workflows(next, registry);
    for (const key of new Set([...oldWorkflows.keys(), ...nextWorkflows.keys()])) {
      const block = nextWorkflows.get(key);
      const states = mapById(block?.states ?? []);
      const activeRefs = new Map();
      const fields = workflowFields(block).map(field => ({ ...field,
        type: field.target ? 'reference' : block?.textFields?.includes(field) ? 'text' : 'number',
        maxLength: block?.textFields?.includes(field) ? workflowTextLimit : undefined }));
      inspect('workflow', key, read('workflow', key), block, (row, add, index) => {
        if (!states.has(row.state)) add('unknown-workflow-state');
        if (block) checkFields(row.values ?? {}, fields, add);
        if (block?.deadline && row.dueAt !== undefined && !validDeadline(row.dueAt)) add('invalid-workflow-deadline');
        const exclusive = block?.exclusiveActive;
        if (exclusive?.states.includes(row.state)) {
          const reference = row.values?.[exclusive.field];
          if (reference && activeRefs.has(reference)) add('duplicate-active-reference', exclusive.field, activeRefs.get(reference));
          else if (reference) activeRefs.set(reference, index);
        }
        const timer = row.run?.timer;
        if (row.run !== undefined && (!object(row.run) || !Array.isArray(row.run.jobs))) add('invalid-workflow-run');
        if (timer?.status === 'waiting') {
          report.scanned.pendingJobs++;
          if (!Number.isFinite(timer.dueAt) || row.state !== timer.state || !block?.durable?.timers?.some(item => item.state === timer.state && item.next === timer.next)) {
            add('pending-timer-incompatible');
          }
        }
        for (const job of Array.isArray(row.run?.jobs) ? row.run.jobs : []) {
          if (job?.status !== 'pending') continue;
          report.scanned.pendingJobs++;
          if (typeof job.id !== 'string' || !Number.isFinite(job.dueAt) || !states.has(job.state) || job.action !== 'write-receipt' ||
            !block?.durable?.onEnter?.some(item => item.state === job.state && item.action === job.action)) add('pending-receipt-incompatible');
        }
      });
    }
  }
  return report;
}
