import { computedOps, currencyCodes, parseDecimalValue } from './data-semantics.mjs';
import { entityTextLimit, referenceInputLimit } from './form-limits.mjs';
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
export const allEntityFields = entity => [
  ...entity.fields,
  ...(entity.computed ?? []).map(spec => ({ ...spec, type: spec.op === 'concat' ? 'text' : 'number', computed: true }))
];

export function validateEntities(app) {
  if (!Object.hasOwn(app, 'entities')) return new Map();
  list(app.entities, 'app.entities');
  const entities = new Map();
  for (const [i, entity] of app.entities.entries()) {
    const at = 'entities[' + i + ']';
    shape(entity, ['id', 'label', 'fields', 'unique', 'computed'], at);
    id(entity.id, at + '.id'); text(entity.label, at + '.label');
    list(entity.fields, at + '.fields');
    if (entities.has(entity.id)) fail(at + ': duplicate entity id');
    entities.set(entity.id, entity);
    const fields = new Set();
    const fieldMap = new Map();
    for (const [index, field] of entity.fields.entries()) {
      const fieldAt = at + '.fields[' + index + ']';
      shape(field, ['id', 'label', 'type', 'required', 'default', 'target', 'currency'], fieldAt);
      id(field.id, fieldAt + '.id'); text(field.label, fieldAt + '.label');
      if (fields.has(field.id)) fail(fieldAt + ': duplicate field id');
      fields.add(field.id);
      fieldMap.set(field.id, field);
      if (!types.includes(field.type)) fail(fieldAt + ': unsupported field type');
      if (Object.hasOwn(field, 'required') && typeof field.required !== 'boolean') fail(fieldAt + ': required must be true or false');
      if (Object.hasOwn(field, 'currency')) {
        if (field.type !== 'number' || !currencyCodes.includes(field.currency)) {
          fail(fieldAt + ': currency requires number type and must be USD, EUR or GBP');
        }
      }
      if (field.type === 'reference') {
        id(field.target, fieldAt + '.target');
        if (Object.hasOwn(field, 'default')) fail(fieldAt + ': reference fields cannot have defaults');
      } else {
        if (Object.hasOwn(field, 'target')) fail(fieldAt + ': target is only for reference fields');
        if (Object.hasOwn(field, 'default')) {
          if (!validEntityValue(field.type, field.default)) fail(fieldAt + ': invalid default for ' + field.type);
          if (field.currency && parseDecimalValue(String(field.default), { currency: field.currency, label: field.label }).error) {
            fail(fieldAt + ': default exceeds decimal places for ' + field.currency);
          }
        }
      }
    }
    if (Object.hasOwn(entity, 'computed')) {
      if (!Array.isArray(entity.computed) || !entity.computed.length || entity.computed.length > 12) {
        fail(at + ': computed must be a list of 1 to 12 calculated fields');
      }
      for (const [cIndex, comp] of entity.computed.entries()) {
        const compAt = at + '.computed[' + cIndex + ']';
        shape(comp, ['id', 'label', 'op', 'fields', 'currency', 'precision', 'separator'], compAt);
        id(comp.id, compAt + '.id'); text(comp.label, compAt + '.label');
        if (fields.has(comp.id)) fail(compAt + ': duplicate field id ' + comp.id);
        fields.add(comp.id);
        if (!computedOps.includes(comp.op)) fail(compAt + ': unsupported computed op');
        list(comp.fields, compAt + '.fields');
        if (comp.fields.length < 2 || comp.fields.length > 6) fail(compAt + ': computed fields need 2 to 6 inputs');
        if ((comp.op === 'subtract' || comp.op === 'divide') && comp.fields.length !== 2) {
          fail(compAt + ': subtract and divide require exactly 2 fields');
        }
        for (const sourceId of comp.fields) {
          const sourceField = fieldMap.get(sourceId);
          if (!sourceField) fail(compAt + ': unknown source field ' + sourceId);
          if (comp.op === 'concat') {
            if (sourceField.type === 'reference') fail(compAt + ': concat cannot use reference fields');
          } else if (sourceField.type !== 'number') {
            fail(compAt + ': numeric computation requires number fields');
          }
        }
        if (Object.hasOwn(comp, 'currency')) {
          if (comp.op === 'concat' || !currencyCodes.includes(comp.currency)) {
            fail(compAt + ': currency requires a numeric computation and must be USD, EUR or GBP');
          }
        }
        if (Object.hasOwn(comp, 'precision')) {
          if (comp.op === 'concat' || !Number.isInteger(comp.precision) || comp.precision < 0 || comp.precision > 6) {
            fail(compAt + ': precision requires a numeric computation and integer from 0 to 6');
          }
        }
        if (Object.hasOwn(comp, 'separator')) {
          if (comp.op !== 'concat' || typeof comp.separator !== 'string' || comp.separator.length > 20) {
            fail(compAt + ': separator requires concat and at most 20 characters');
          }
        }
      }
    }
    const storedIds = new Set(entity.fields.map(f => f.id));
    if (Object.hasOwn(entity, 'unique')) {
      list(entity.unique, at + '.unique');
      if (entity.unique.length > 8) fail(at + ': at most eight unique keys');
      const keys = new Set();
      for (const key of entity.unique) {
        list(key, at + '.unique key');
        if (key.length > 6 || key.some(field => !storedIds.has(field)) || new Set(key).size !== key.length) {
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
      const parsed = parseDecimalValue(raw, { currency: field.currency, label: field.label });
      if (parsed.error) return parsed;
      value = parsed.value;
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
