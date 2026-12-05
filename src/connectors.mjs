import { fail, id, shape } from './validation.mjs';

const types = new Set(['text', 'number', 'boolean']);
function scalar(value, type) {
  if (type === 'text') return typeof value === 'string' && value.length <= 500;
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return type === 'boolean' && typeof value === 'boolean';
}

function fields(value, at, withChoices) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 100) {
    fail(at + ' must be a field map of at most 100 entries');
  }
  const normalized = Object.create(null);
  for (const [key, descriptor] of Object.entries(value)) {
    id(key, at + '.field');
    if (withChoices) shape(descriptor, ['type', 'choices'], at + '.' + key);
    const type = withChoices ? descriptor.type : descriptor;
    if (!types.has(type)) fail(at + ': invalid field type for ' + key);
    const choices = withChoices && descriptor.choices;
    if (choices !== false && choices !== undefined &&
        (!Array.isArray(choices) || !choices.length || choices.length > 100 || !choices.every(item => scalar(item, type)))) {
      fail(at + ': invalid choices for ' + key);
    }
    normalized[key] = Object.freeze({ type, ...(choices ? { choices: Object.freeze(choices.slice()) } : {}) });
  }
  return Object.freeze(normalized);
}

// Validate before registration and capture immutable metadata. Code is supplied by the host, never by JSON.
export function defineConnector(name, entry) {
  id(name, 'connector id');
  if (!Array.isArray(entry?.permissions) || new Set(entry.permissions).size !== entry.permissions.length) {
    fail('connector permissions must be a list of unique names');
  }
  for (const permission of entry.permissions) if (!/^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)+$/.test(permission)) fail('invalid connector permission');
  const operations = Object.create(null);
  if (!entry.operations || !Object.keys(entry.operations).length) fail('connector needs at least one operation');
  for (const [operationId, operation] of Object.entries(entry.operations)) {
    id(operationId, 'connector operation');
    if (typeof operation?.run !== 'function') fail('connector operation needs a run function');
    operations[operationId] = Object.freeze({
      input: fields(operation.input, 'connector input', true),
      rows: fields(operation.rows, 'connector rows', false),
      run: operation.run
    });
  }
  return Object.freeze({ name, permissions: Object.freeze([...entry.permissions]), operations: Object.freeze(operations) });
}

export function checkConnectorInput(operation, input, at = 'connector input') {
  shape(input, Object.keys(operation.input), at);
  for (const [field, contract] of Object.entries(operation.input)) {
    if (!Object.hasOwn(input, field) || !scalar(input[field], contract.type) ||
        (contract.choices && !contract.choices.includes(input[field]))) fail(at + ': invalid field ' + field);
  }
}

export function invokeConnector(operation, input) {
  checkConnectorInput(operation, input);
  const data = operation.run(Object.freeze({ ...input }));
  if (!Array.isArray(data) || data.length > 1000) fail('connector did not return a supported row list');
  return data.map(row => {
    shape(row, Object.keys(operation.rows), 'connector result row');
    const pairs = Object.entries(operation.rows).map(([key, contract]) => {
      if (!Object.hasOwn(row, key) || !scalar(row[key], contract.type)) fail('connector returned invalid field ' + key);
      return [key, row[key]];
    });
    return Object.fromEntries(pairs);
  });
}
