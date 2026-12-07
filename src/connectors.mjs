import { validEntityValue } from './entities.mjs';
import { fail, id, shape } from './validation.mjs';

const types = new Set(['text', 'number', 'boolean', 'date', 'time']);
const errorKinds = new Set([
  'invalid-input',
  'permission-denied',
  'temporary-failure',
  'permanent-failure',
  'invalid-output'
]);

export class ConnectorError extends Error {
  constructor(kind, message, { code, status, retryable, retryAfterMs, uncertain } = {}) {
    if (!errorKinds.has(kind)) throw new Error('Unsupported connector error kind: ' + kind);
    super(message);
    this.name = 'ConnectorError';
    this.kind = kind;
    this.retryable = retryable ?? (kind === 'temporary-failure');
    this.code = code ?? kind;
    this.status = status ?? null;
    this.retryAfterMs = retryAfterMs ?? null;
    this.uncertain = Boolean(uncertain);
  }
}

export function connectorError(kind, message, details) {
  return new ConnectorError(kind, message, details);
}

function scalar(value, type) {
  if (type === 'text') return typeof value === 'string' && value.length <= 500;
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'boolean') return typeof value === 'boolean';
  return validEntityValue(type, value);
}

function fields(value, at, withDescriptors) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 100) {
    fail(at + ' must be a field map of at most 100 entries');
  }
  const normalized = Object.create(null);
  for (const [key, descriptor] of Object.entries(value)) {
    id(key, at + '.field');
    if (withDescriptors) shape(descriptor, ['type', 'choices', 'required'], at + '.' + key);
    const type = withDescriptors ? descriptor.type : descriptor;
    if (!types.has(type)) fail(at + ': invalid field type for ' + key);
    let required = true;
    if (withDescriptors && Object.hasOwn(descriptor, 'required')) {
      if (typeof descriptor.required !== 'boolean') fail(at + ': required must be true or false for ' + key);
      required = descriptor.required;
    }
    const choices = withDescriptors && descriptor.choices;
    if (choices !== false && choices !== undefined &&
        (!Array.isArray(choices) || !choices.length || choices.length > 100 || !choices.every(item => scalar(item, type)))) {
      fail(at + ': invalid choices for ' + key);
    }
    normalized[key] = Object.freeze({
      type,
      ...(withDescriptors && !required ? { required: false } : {}),
      ...(choices ? { choices: Object.freeze(choices.slice()) } : {})
    });
  }
  return Object.freeze(normalized);
}

function validateRecord(schema, row, at) {
  shape(row, Object.keys(schema), at);
  const pairs = Object.entries(schema).map(([key, contract]) => {
    const type = typeof contract === 'string' ? contract : contract.type;
    if (!Object.hasOwn(row, key) || !scalar(row[key], type)) fail('connector returned invalid field ' + key);
    return [key, row[key]];
  });
  return Object.fromEntries(pairs);
}

// Validate before registration and capture immutable metadata. Code is supplied by the host, never by JSON.
export function defineConnector(name, entry) {
  id(name, 'connector id');
  if (!Array.isArray(entry?.permissions) || new Set(entry.permissions).size !== entry.permissions.length) {
    fail('connector permissions must be a list of unique names');
  }
  const declaredPermissions = new Set(entry.permissions);
  for (const permission of entry.permissions) {
    if (!/^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)+$/.test(permission)) fail('invalid connector permission');
  }
  const operations = Object.create(null);
  if (!entry.operations || !Object.keys(entry.operations).length) fail('connector needs at least one operation');
  for (const [operationId, operation] of Object.entries(entry.operations)) {
    id(operationId, 'connector operation');
    shape(operation, ['input', 'rows', 'result', 'mode', 'maxRows', 'timeoutMs', 'requiredPermissions', 'run'],
      'connector operation ' + operationId);
    if (typeof operation?.run !== 'function') fail('connector operation needs a run function');
    const hasRows = Object.hasOwn(operation, 'rows');
    const hasResult = Object.hasOwn(operation, 'result');
    if (hasRows === hasResult) fail('connector operation ' + operationId + ' must declare either rows or result');
    const mode = operation.mode ?? 'read';
    if (!['read', 'write'].includes(mode)) fail('connector operation mode must be read or write');
    const maxRows = operation.maxRows ?? 1000;
    if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 1000) fail('connector maxRows must be an integer from 1 to 1000');
    const timeoutMs = operation.timeoutMs ?? 5000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 60_000) {
      fail('connector timeoutMs must be an integer from 50 to 60000');
    }
    let requiredPermissions = entry.permissions;
    if (Object.hasOwn(operation, 'requiredPermissions')) {
      if (!Array.isArray(operation.requiredPermissions) ||
          new Set(operation.requiredPermissions).size !== operation.requiredPermissions.length ||
          operation.requiredPermissions.some(perm => !declaredPermissions.has(perm))) {
        fail('connector operation requiredPermissions must reference unique declared connector permissions');
      }
      requiredPermissions = operation.requiredPermissions;
    }
    operations[operationId] = Object.freeze({
      mode,
      maxRows,
      timeoutMs,
      requiredPermissions: Object.freeze([...requiredPermissions]),
      input: fields(operation.input, 'connector input', true),
      ...(hasRows ? { rows: fields(operation.rows, 'connector rows', false) } : { result: fields(operation.result, 'connector result', false) }),
      run: operation.run
    });
  }
  return Object.freeze({ name, permissions: Object.freeze([...entry.permissions]), operations: Object.freeze(operations) });
}

export function checkConnectorInput(operation, input, at = 'connector input') {
  shape(input, Object.keys(operation.input), at);
  for (const [field, contract] of Object.entries(operation.input)) {
    const present = Object.hasOwn(input, field) && input[field] !== undefined;
    if (!present) {
      if (contract.required === false) continue;
      fail(at + ': invalid field ' + field);
    }
    if (!scalar(input[field], contract.type) ||
        (contract.choices && !contract.choices.includes(input[field]))) fail(at + ': invalid field ' + field);
  }
}

export function invokeConnector(operation, input) {
  checkConnectorInput(operation, input);
  if (!operation.rows) fail('synchronous invokeConnector requires a list operation');
  const data = operation.run(Object.freeze({ ...input }));
  if (data && typeof data.then === 'function') fail('synchronous invokeConnector cannot run an async operation');
  if (!Array.isArray(data) || data.length > operation.maxRows) fail('connector did not return a supported row list');
  return data.map(row => validateRecord(operation.rows, row, 'connector result row'));
}

export async function invokeConnectorAsync(operation, input, { permissions, timeoutMs, signal, connection } = {}) {
  if (permissions !== undefined) {
    const granted = permissions instanceof Set ? permissions : new Set(permissions);
    for (const required of operation.requiredPermissions ?? []) {
      if (!granted.has(required)) {
        throw connectorError('permission-denied', 'Missing connector permission: ' + required + '.', { code: 'missing-permission' });
      }
    }
  }
  try { checkConnectorInput(operation, input); }
  catch (error) { throw connectorError('invalid-input', error.message); }

  const effectiveTimeout = timeoutMs === undefined ? operation.timeoutMs : Math.min(timeoutMs, operation.timeoutMs);
  if (!Number.isFinite(effectiveTimeout) || effectiveTimeout < 1) {
    throw connectorError('invalid-input', 'Connector timeout must be a positive number of milliseconds.');
  }
  const controller = new AbortController();
  let timedOut = false;
  const runSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const deadlineAt = Date.now() + effectiveTimeout;
  const cleanInput = Object.freeze(Object.fromEntries(
    Object.entries(input ?? {}).filter(([, value]) => value !== undefined)
  ));

  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      const err = connectorError('temporary-failure', 'Connector operation timed out.', { code: 'timeout' });
      controller.abort(err);
      reject(err);
    }, effectiveTimeout);
  });

  let raw;
  try {
    raw = await Promise.race([
      Promise.resolve().then(() => operation.run(cleanInput, { signal: runSignal, deadlineAt, connection })),
      timeoutPromise
    ]);
  } catch (error) {
    if (error instanceof ConnectorError) throw error;
    if (timedOut || controller.signal.aborted) {
      throw connectorError('temporary-failure', 'Connector operation timed out.', { code: 'timeout' });
    }
    throw connectorError('permanent-failure', error?.message || 'Connector operation failed.');
  } finally {
    clearTimeout(timer);
  }

  try {
    if (operation.rows) {
      if (!Array.isArray(raw) || raw.length > operation.maxRows) {
        fail('connector did not return a bounded row list (max ' + operation.maxRows + ')');
      }
      return raw.map(row => validateRecord(operation.rows, row, 'connector result row'));
    }
    return validateRecord(operation.result, raw, 'connector result');
  } catch (error) {
    throw connectorError('invalid-output', error.message);
  }
}
