import { appPages, walkBlocks } from './application.mjs';
import { fingerprint } from './fingerprint.mjs';
import { referenceInputLimit } from './form-limits.mjs';
import { assessReleaseData } from './release-data.mjs';
import { fail, id, list, shape } from './validation.mjs';

const map = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function entries(value, name) {
  if (!map(value) || Object.keys(value).length < 1 || Object.keys(value).length > 100) fail('Expected a bounded map for ' + name);
  return Object.entries(value);
}
function validReference(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= referenceInputLimit &&
    value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);
}

function targetCollections(apps, registry) {
  if (!apps) return null;
  const result = new Map();
  for (const app of apps.values()) {
    for (const entity of app.entities ?? []) result.set('entities/' + app.id + '.' + entity.id + '.json',
      new Set(entity.fields.filter(field => field.type === 'reference').map(field => field.id)));
    for (const page of appPages(app)) for (const { block } of walkBlocks(page.blocks, registry)) {
      if (block.type === 'workflow') result.set(app.id + '.' + block.id + '.json',
        new Set((block.referenceFields ?? []).map(field => field.id)));
    }
  }
  return result;
}

function steps(plan, target) {
  list(plan, 'migration plan');
  const byPath = new Map();
  for (const entry of plan) {
    shape(entry, ['app', 'workflow', 'entity', 'states', 'backfill', 'references'], 'record migration');
    id(entry.app, 'migration app');
    const entity = Object.hasOwn(entry, 'entity');
    if (entity === Object.hasOwn(entry, 'workflow')) fail('Choose exactly one entity or workflow collection per migration');
    const name = entity ? entry.entity : entry.workflow;
    id(name, 'migration collection');
    const path = (entity ? 'entities/' : '') + entry.app + '.' + name + '.json';
    if (byPath.has(path)) fail('Duplicate migration for ' + path);
    if (!entry.states && !entry.backfill && !entry.references) fail('Migration entry needs at least one change');
    if ((entity || entry.backfill !== undefined || entry.references !== undefined) && !target) fail('Backfills and reference changes require target app definitions');
    if (target && !target.has(path)) fail('Migration collection is not in the target definitions: ' + path);
    if (Object.hasOwn(entry, 'states')) {
      if (entity) fail('Only workflow records can rename states');
      for (const [from, to] of entries(entry.states, 'states')) {
        id(from, 'old state'); id(to, 'new state');
      }
    }
    for (const [field, value] of entry.backfill === undefined ? [] : entries(entry.backfill, 'backfill')) {
      id(field, 'backfill field');
      if (!['string', 'number', 'boolean'].includes(typeof value) ||
        typeof value === 'string' && value.length > referenceInputLimit ||
        typeof value === 'number' && !Number.isFinite(value)) fail('Backfill values must be bounded text, finite numbers, or booleans');
    }
    for (const [field, aliases] of entry.references === undefined ? [] : entries(entry.references, 'references')) {
      id(field, 'reference field');
      if (!target?.get(path)?.has(field)) fail('Reference changes require a declared reference field: ' + field);
      for (const [from, to] of entries(aliases, 'reference IDs')) {
        if (!validReference(from) || !validReference(to)) fail('Invalid migration reference ID');
      }
    }
    byPath.set(path, entry);
  }
  return byPath;
}

function applyRow(row, step, count) {
  let changed = false;
  function rename(object, key, counter) {
    const previous = object[key];
    if (!Object.hasOwn(step.states, previous) || step.states[previous] === previous) return;
    object[key] = step.states[previous];
    count[counter]++;
    changed = true;
  }
  if (step.states) {
    if (typeof row.state !== 'string') fail('Cannot migrate a record without a workflow state');
    rename(row, 'state', 'states');
    if (row.run?.timer) {
      rename(row.run.timer, 'state', 'timerFields');
      rename(row.run.timer, 'next', 'timerFields');
    }
    for (const job of row.run?.jobs ?? []) if (job.status === 'pending') rename(job, 'state', 'receiptJobs');
  }
  if ((step.backfill || step.references) && row.values !== undefined && !map(row.values)) fail('Cannot migrate invalid record values');
  for (const [field, value] of Object.entries(step.backfill ?? {})) {
    if (Object.hasOwn(row.values ?? {}, field)) continue;
    row.values = { ...row.values, [field]: value };
    count.backfills++;
    changed = true;
  }
  for (const [field, values] of Object.entries(step.references ?? {})) {
    const previous = row.values?.[field];
    if (typeof previous !== 'string' || !Object.hasOwn(values, previous) || previous === values[previous]) continue;
    row.values = { ...row.values, [field]: values[previous] };
    count.references++;
    changed = true;
  }
  if (changed) {
    count.records++;
    if (step.workflow) row.revision = fingerprint(row);
  }
}
function totals(files) {
  const counts = { records: 0, waitingTimers: 0, pendingReceipts: 0, receiptFiles: 0 };
  for (const entry of files) {
    if (entry.path.startsWith('receipts/')) { counts.receiptFiles++; continue; }
    const rows = JSON.parse(entry.content);
    counts.records += rows.length;
    for (const row of rows) {
      if (row.run?.timer?.status === 'waiting') counts.waitingTimers++;
      for (const job of row.run?.jobs ?? []) if (job.status === 'pending') counts.pendingReceipts++;
    }
  }
  return counts;
}

export function rehearseStorageChanges(source, plan, { apps, registry } = {}) {
  const target = targetCollections(apps, registry);
  const pending = steps(plan, target);
  const collections = [];
  const files = source.files.map(entry => {
    const step = pending.get(entry.path);
    if (!step) return entry;
    pending.delete(entry.path);
    const rows = JSON.parse(entry.content);
    const count = { collection: entry.path, records: 0, states: 0, timerFields: 0, receiptJobs: 0, backfills: 0, references: 0 };
    for (const row of rows) applyRow(row, step, count);
    collections.push(count);
    return count.records ? { ...entry, content: JSON.stringify(rows) + '\n' } : entry;
  });
  if (pending.size) fail('Migration refers to a collection not found in the snapshot: ' + [...pending.keys()].join(', '));
  const report = { sourceDigest: source.digest, before: totals(source.files), after: totals(files), collections };
  if (target) {
    const rows = new Map(files.filter(file => !file.path.startsWith('receipts/')).map(file => [file.path, file.content]));
    const orphanedCollections = [...rows.keys()].filter(path => !target.has(path));
    const storage = { read(scope, app, collection) {
      return JSON.parse(rows.get((scope === 'entity' ? 'entities/' : '') + app + '.' + collection + '.json') ?? '[]');
    } };
    report.targetCheck = { ...assessReleaseData({ after: apps, registry, storage }),
      orphanedCollections: orphanedCollections.slice(0, 30), orphanedCount: orphanedCollections.length };
  }
  return { files, report };
}
