import { randomUUID } from 'node:crypto';
import { readEntityForm } from './entities.mjs';
import { fingerprint } from './fingerprint.mjs';

export const entityRevisionField = '_sintheto_revision';
export const entityRevision = row => fingerprint(row);
export const copySourceField = '_sintheto_copy_from';
export const copyKeepField = '_sintheto_copy_keep';

const limit = 1000;
export const missingReference = Symbol('unassigned reference');
function uniqueConflict(entity, rows, values, except) {
  for (const key of entity.unique ?? []) {
    if (key.some(field => !Object.hasOwn(values, field))) continue;
    if (rows.some(row => row.id !== except && key.every(field => row.values[field] === values[field]))) {
      const labels = key.map(id => entity.fields.find(field => field.id === id).label);
      return { status: 409, messageId: 'validation.uniqueConflict', messageParams: { fields: labels },
        message: 'A record already uses this combination: ' + labels.join(' and ') + '.' };
    }
  }
}

// All mutations go through the same synchronous read/validate/write path.
// Storage is scoped by app in the caller.
export function createEntityOperations({ entities, readEntity, saveEntity }) {
  const definition = entityId => {
    const entity = entities.get(entityId);
    if (!entity) throw new Error('Unknown entity collection: ' + entityId);
    return entity;
  };
  function create(entityId, form, copyChildren) {
    const entity = definition(entityId);
    const parsed = readEntityForm(entity, form, readEntity);
    if (parsed.error) return { status: 422, message: parsed.error, messageId: parsed.messageId, messageParams: parsed.messageParams };
    const rows = readEntity(entityId);
    if (rows.length >= limit) return { status: 409, messageId: 'validation.entityLimit', message: 'This local demo supports 1,000 records per entity.' };
    const conflict = uniqueConflict(entity, rows, parsed.values);
    if (conflict) return conflict;
    const record = { id: randomUUID(), values: parsed.values };
    const sourceId = copyChildren ? form.get(copySourceField)?.trim() : '';
    if (sourceId) {
      if (!rows.some(row => row.id === sourceId)) return { status: 422, messageId: 'validation.copySourceRequired', message: 'Choose an existing record to copy from.' };
      const childEntity = definition(copyChildren.entity);
      const childRows = readEntity(copyChildren.entity);
      const sourceChildren = childRows.filter(row => row.values[copyChildren.referenceField] === sourceId);
      if (childRows.length + sourceChildren.length > limit) {
        return { status: 409, messageId: 'validation.entityLimit', message: 'This local demo supports 1,000 records per entity.' };
      }
      const keepOmitted = Boolean(copyChildren.optionalKeepLabel) && form.get(copyKeepField) === 'yes';
      const omitted = new Set(keepOmitted ? [] : copyChildren.omitFields ?? []);
      const copied = [];
      for (const source of sourceChildren) {
        const values = {};
        for (const field of childEntity.fields) {
          if (field.id === copyChildren.referenceField) values[field.id] = record.id;
          else if (omitted.has(field.id)) {
            if (Object.hasOwn(field, 'default')) values[field.id] = field.default;
          } else if (Object.hasOwn(source.values, field.id)) {
            if (field.type === 'reference') {
              if (readEntity(field.target).some(parent => parent.id === source.values[field.id])) {
                values[field.id] = source.values[field.id];
              } else if (field.required) {
                return { status: 422, messageId: 'validation.copyReferenceMissing', messageParams: { field: field.label },
                  message: field.label + ' must reference an existing record.' };
              }
            } else {
              values[field.id] = source.values[field.id];
            }
          }
        }
        const childConflict = uniqueConflict(childEntity, [...childRows, ...copied], values);
        if (childConflict) return childConflict;
        copied.push({ id: randomUUID(), values });
      }
      saveEntity(entityId, [...rows, record]);
      if (copied.length) saveEntity(copyChildren.entity, [...childRows, ...copied]);
      return { record, copied };
    }
    saveEntity(entityId, [...rows, record]);
    return { record };
  }
  function update(entityId, recordId, form) {
    const entity = definition(entityId);
    const rows = readEntity(entityId);
    const index = rows.findIndex(row => row.id === recordId);
    if (index === -1) return { status: 404, messageId: 'validation.notFound', message: 'Record not found.' };
    const parsed = readEntityForm(entity, form, readEntity);
    const tokens = form.getAll(entityRevisionField);
    if (tokens.length !== 1 || tokens[0] !== entityRevision(rows[index])) {
      return { status: 409, code: 'entity-revision-conflict',
        messageId: 'validation.entityRevisionConflict',
        message: 'This editor is out of date. Review the latest record before saving again.',
        attemptedValues: parsed.values };
    }
    if (parsed.error) return { status: 422, message: parsed.error, messageId: parsed.messageId, messageParams: parsed.messageParams };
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
export function listEntityRecords(rows, { search, filters, sort, descending, page, pageSize }) {
  const term = normalize(search.term);
  const found = rows.filter(({ values }) =>
    (!term || search.fields.some(key => normalize(values[key]).includes(term))) &&
    [...filters].every(([key, value]) => (value === missingReference ? !Object.hasOwn(values, key) : normalize(values[key]) === normalize(value)))
  );
  if (sort) found.sort((a, b) => {
    const x = a.values[sort], y = b.values[sort];
    if (x === undefined || y === undefined) {
      if (x !== y) return x === undefined ? 1 : -1;
      return a.id.localeCompare(b.id);
    }
    const compared = typeof x === 'number' && typeof y === 'number'
      ? Math.sign(x - y)
      : normalize(x).localeCompare(normalize(y), 'en');
    return compared === 0 ? a.id.localeCompare(b.id) : descending ? -compared : compared;
  });
  const pages = Math.max(1, Math.ceil(found.length / pageSize));
  const current = Math.min(pages, Math.max(1, page));
  return { total: found.length, pages, current, rows: found.slice((current - 1) * pageSize, current * pageSize) };
}
