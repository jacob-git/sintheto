import { totalCalculatedRows } from './entity-calculation.mjs';
import { moneyMinorUnits, totalMoneyRows } from './money.mjs';
import { randomUUID } from 'node:crypto';
import { isArchived, readEntityForm, validEntityValue } from './entities.mjs';
import { referenceInputLimit } from './form-limits.mjs';
import { fingerprint } from './fingerprint.mjs';

export const entityRevisionField = '_sintheto_revision';
export const entityRevision = row => fingerprint(row);

const limit = 1000;
export const copyBatchLimit = 100;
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
  function copyRelated(entityId, groupBy, from, to, copyFields) {
    const entity = definition(entityId);
    const group = entity.fields.find(field => field.id === groupBy);
    if (!from || !to || from === to || from.length > referenceInputLimit || to.length > referenceInputLimit) {
      return { status: 422, message: 'Choose two different active records.' };
    }
    const parents = readEntity(group.target);
    if (!parents.some(row => row.id === from) || !parents.some(row => row.id === to)) {
      return { status: 422, message: 'Choose two different active records.' };
    }
    const entireCollection = readAllEntityRows(entityId);
    if (entireCollection.some(row => !row?.values || typeof row.values !== 'object' || Array.isArray(row.values))) {
      return { status: 422, message: 'The collection contains invalid records. No records were copied.' };
    }
    if (entireCollection.some(row => row.values[groupBy] === to)) {
      return { status: 409, message: 'This destination already has records. No records were copied.' };
    }
    const source = entireCollection.filter(row => !isArchived(row) && row.values[groupBy] === from);
    if (!source.length || source.length > copyBatchLimit) {
      return { status: 422, message: 'Choose a source with 1 to ' + copyBatchLimit + ' active records.' };
    }
    if (entireCollection.length + source.length > limit) {
      return { status: 409, message: 'The copy would exceed the collection limit. No records were copied.' };
    }
    const fields = entity.fields.filter(field => copyFields.includes(field.id));
    const defaults = entity.fields.filter(field => field.id !== groupBy && Object.hasOwn(field, 'default'))
      .map(field => [field.id, field.default]);
    const staged = [...entireCollection];
    for (const row of source) {
      const values = { ...Object.fromEntries(defaults), [groupBy]: to };
      for (const field of fields) {
        if (!Object.hasOwn(row.values, field.id)) {
          if (field.required && !Object.hasOwn(field, 'default')) {
            return { status: 422, message: 'Source is missing a required value for ' + field.label + '. No records were copied.' };
          }
          continue;
        }
        const value = row.values[field.id];
        if (!validEntityValue(field.type, value, field)) {
          return { status: 422, message: 'Source contains an invalid value for ' + field.label + '. No records were copied.' };
        }
        values[field.id] = value;
      }
      const conflict = uniqueConflict(entity, staged, values);
      if (conflict) return conflict;
      staged.push({ id: randomUUID(), values });
    }
    saveEntity(entityId, staged);
    return { copied: source.length };
  }
  return { create, update, lookup, copyRelated };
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
