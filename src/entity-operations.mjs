import { totalCalculatedRows } from './entity-calculation.mjs';
import { moneyMinorUnits, totalMoneyRows } from './money.mjs';
import { randomUUID } from 'node:crypto';
import { isArchived, readEntityForm } from './entities.mjs';
import { fingerprint } from './fingerprint.mjs';

export const entityRevisionField = '_sintheto_revision';
export const entityRevision = row => fingerprint(row);

const limit = 1000;
export const missingReference = Symbol('unassigned reference');
function uniqueConflict(entity, rows, values, except) {
  for (const key of entity.unique ?? []) {
    if (key.some(field => !Object.hasOwn(values, field))) continue;
    if (rows.some(row => row.id !== except && key.every(field => row.values[field] === values[field]))) {
      const labels = key.map(id => entity.fields.find(field => field.id === id).label);
      return { status: 409, message: 'A record already uses this combination: ' + labels.join(' and ') + '.' };
    }
  }
}

// All mutations go through the same synchronous read/validate/write path.
// Storage is scoped by app in the caller.
export function createEntityOperations({ entities, readEntity, readAllEntityRows = readEntity, saveEntity }) {
  const definition = entityId => {
    const entity = entities.get(entityId);
    if (!entity) throw new Error('Unknown entity collection: ' + entityId);
    return entity;
  };
  function create(entityId, form) {
    const entity = definition(entityId);
    const parsed = readEntityForm(entity, form, readEntity);
    if (parsed.error) return { status: 422, message: parsed.error };
    const rows = readAllEntityRows(entityId);
    if (rows.length >= limit) return { status: 409, message: 'This local demo supports 1,000 records per entity.' };
    const conflict = uniqueConflict(entity, rows, parsed.values);
    if (conflict) return conflict;
    const record = { id: randomUUID(), values: parsed.values };
    saveEntity(entityId, [...rows, record]);
    return { record };
  }
  function update(entityId, recordId, form) {
    const entity = definition(entityId);
    const rows = readAllEntityRows(entityId);
    const index = rows.findIndex(row => row.id === recordId && !isArchived(row));
    if (index === -1) return { status: 404, message: 'Record not found.' };
    const parsed = readEntityForm(entity, form, readEntity);
    const tokens = form.getAll(entityRevisionField);
    if (tokens.length !== 1 || tokens[0] !== entityRevision(rows[index])) {
      return { status: 409, code: 'entity-revision-conflict',
        message: 'This editor is out of date. Review the latest record before saving again.',
        attemptedValues: parsed.values };
    }
    if (parsed.error) return { status: 422, message: parsed.error };
    const conflict = uniqueConflict(entity, rows, parsed.values, recordId);
    if (conflict) return conflict;
    // Rotate even if a later edit restores all of the prior field values.
    const record = { ...rows[index], revision: randomUUID(), values: parsed.values };
    rows[index] = record;
    saveEntity(entityId, rows);
    return { record };
  }
  function lookup(entityId, recordId) {
    definition(entityId);
    return readEntity(entityId).find(row => row.id === recordId);
  }
  return { create, update, lookup };
}

const normalize = value => String(value ?? '').toLowerCase();
export function listEntityRecords(rows, { search, filters, sort, sortField, descending, page, pageSize, moneyFields = [], calculatedFields = [] }) {
  const term = normalize(search.term);
  const found = rows.filter(({ values }) =>
    (!term || search.fields.some(key => normalize(values[key]).includes(term))) &&
    [...filters].every(([key, value]) => (value === missingReference ? !Object.hasOwn(values, key) : normalize(values[key]) === normalize(value)))
  );
  const calculatedTotals = calculatedFields.map(field => totalCalculatedRows(found, field));
  if (sort) found.sort((a, b) => {
    const x = a.values[sort], y = b.values[sort];
    if (x === undefined || y === undefined) {
      if (x !== y) return x === undefined ? 1 : -1;
      return a.id.localeCompare(b.id);
    }
    let compared;
    if (sortField?.type === 'money') {
      const aUnits = moneyMinorUnits(x, sortField), bUnits = moneyMinorUnits(y, sortField);
      if (aUnits === null || bUnits === null) {
        if (aUnits !== bUnits) return aUnits === null ? 1 : -1;
        compared = 0;
      } else compared = aUnits < bUnits ? -1 : aUnits > bUnits ? 1 : 0;
    } else compared = typeof x === 'number' && typeof y === 'number'
      ? Math.sign(x - y)
      : normalize(x).localeCompare(normalize(y), 'en');
    return compared === 0 ? a.id.localeCompare(b.id) : descending ? -compared : compared;
  });
  const pages = Math.max(1, Math.ceil(found.length / pageSize));
  const current = Math.min(pages, Math.max(1, page));
  return { total: found.length, pages, current, calculatedTotals, moneyTotals: moneyFields.map(field => ({ field, ...totalMoneyRows(found, field) })), rows: found.slice((current - 1) * pageSize, current * pageSize) };
}
