import { entityTextLimit, numberInputLimit, referenceInputLimit } from './form-limits.mjs';
import { fail, id, list, shape, text } from './validation.mjs';

const types = ['text', 'number', 'boolean', 'date', 'time', 'reference'];
function calendarDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export const validEntityValue = (type, value) => ({
  text: () => typeof value === 'string' && value.trim().length > 0 && value.length <= entityTextLimit,
  number: () => typeof value === 'number' && Number.isFinite(value),
  boolean: () => typeof value === 'boolean',
  date: () => calendarDate(value),
  time: () => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
})[type]?.() ?? false;

export function recordLabel(row, entity) {
  const label = entity.fields.find(field => field.type === 'text' && row.values[field.id]);
  return label ? row.values[label.id] : row.id;
}

export const entityCollection = app => new Map((app.entities ?? []).map(entity => [entity.id, entity]));

export function validateEntities(app) {
  if (!Object.hasOwn(app, 'entities')) return new Map();
  list(app.entities, 'app.entities');
  const entities = new Map();
  for (const [i, entity] of app.entities.entries()) {
    const at = 'entities[' + i + ']';
    shape(entity, ['id', 'label', 'fields', 'unique'], at);
    id(entity.id, at + '.id'); text(entity.label, at + '.label');
    list(entity.fields, at + '.fields');
    if (entities.has(entity.id)) fail(at + ': duplicate entity id');
    entities.set(entity.id, entity);
    const fields = new Set();
    for (const [index, field] of entity.fields.entries()) {
      const fieldAt = at + '.fields[' + index + ']';
      shape(field, ['id', 'label', 'type', 'required', 'default', 'target'], fieldAt);
      id(field.id, fieldAt + '.id'); text(field.label, fieldAt + '.label');
      if (fields.has(field.id)) fail(fieldAt + ': duplicate field id');
      fields.add(field.id);
      if (!types.includes(field.type)) fail(fieldAt + ': unsupported field type');
      if (Object.hasOwn(field, 'required') && typeof field.required !== 'boolean') fail(fieldAt + ': required must be true or false');
      if (field.type === 'reference') {
        id(field.target, fieldAt + '.target');
        if (Object.hasOwn(field, 'default')) fail(fieldAt + ': reference fields cannot have defaults');
      } else {
        if (Object.hasOwn(field, 'target')) fail(fieldAt + ': target is only for reference fields');
        if (Object.hasOwn(field, 'default') && !validEntityValue(field.type, field.default)) {
          fail(fieldAt + ': invalid default for ' + field.type);
        }
      }
    }
    if (Object.hasOwn(entity, 'unique')) {
      list(entity.unique, at + '.unique');
      if (entity.unique.length > 8) fail(at + ': at most eight unique keys');
      const keys = new Set();
      for (const key of entity.unique) {
        list(key, at + '.unique key');
        if (key.length > 6 || key.some(field => !fields.has(field)) || new Set(key).size !== key.length) {
          fail(at + ': unique keys must use distinct declared fields');
        }
        const signature = [...key].sort().join(',');
        if (keys.has(signature)) fail(at + ': duplicate unique key');
        keys.add(signature);
      }
    }
  }
  for (const [i, entity] of app.entities.entries()) {
    for (const [j, field] of entity.fields.entries()) {
      if (field.type === 'reference' && !entities.has(field.target)) fail(entity.id + '.' + field.id + ': unknown reference target',
        { path: 'entities[' + i + '].fields[' + j + '].target', code: 'entity-reference' });
    }
  }
  return entities;
}

// Values are always checked on the server, including references selected by the UI.
export function readEntityForm(entity, form, readEntity) {
  const pairs = [];
  for (const field of entity.fields) {
    const raw = form.get(field.id)?.trim();
    if (!raw) {
      if (Object.hasOwn(field, 'default')) pairs.push([field.id, field.default]);
      else if (field.required) return { error: field.label + ' is required.', messageId: 'validation.fieldRequired', messageParams: { field: field.label } };
      continue;
    }
    if (field.type === 'reference') {
      if (raw.length > referenceInputLimit || !readEntity(field.target).some(row => row.id === raw)) {
        return { error: field.label + ' must point to an existing record.', messageId: 'validation.fieldExistingRecord', messageParams: { field: field.label } };
      }
      pairs.push([field.id, raw]);
      continue;
    }
    let value;
    if (field.type === 'number') {
      if (raw.length > numberInputLimit || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
        return { error: field.label + ' must be a number.', messageId: 'validation.fieldNumber', messageParams: { field: field.label } };
      }
      value = Number(raw);
    } else if (field.type === 'boolean') {
      if (!['true', 'false'].includes(raw)) {
        return { error: field.label + ' must be true or false.', messageId: 'validation.fieldBoolean', messageParams: { field: field.label } };
      }
      value = raw === 'true';
    } else value = raw;
    if (!validEntityValue(field.type, value)) {
      return { error: 'Invalid value for ' + field.label + '.', messageId: 'validation.fieldInvalid', messageParams: { field: field.label } };
    }
    pairs.push([field.id, value]);
  }
  return { values: Object.fromEntries(pairs) };
}
