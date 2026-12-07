import { randomUUID } from 'node:crypto';
import { activeEntityRows, readEntityForm, validEntityValue } from './entities.mjs';
import { isCalculated } from './entity-calculation.mjs';
import { fingerprint } from './fingerprint.mjs';
import { referenceInputLimit } from './form-limits.mjs';

export const maxEntityCsvBytes = 2 * 1024 * 1024;
const maxRecords = 1000;
const maxColumns = 100;
const rowExamples = 30;

/** Bounded comma-separated records, with RFC-style escaped quotes and physical line numbers. */
function readCsv(input) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > maxEntityCsvBytes || input.includes('\0')) {
    throw new Error('CSV must be UTF-8 text of at most 2 MiB without NUL characters.');
  }
  const csv = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows = [];
  let cells = [], cell = '', state = 'start', line = 1, rowLine = 1, rowHasInput = false;
  function flushCell() {
    if (cells.length >= maxColumns) throw new Error('CSV supports at most 100 columns.');
    cells.push(cell);
    cell = '';
    state = 'start';
  }
  function flushRow() {
    if (rowHasInput) {
      flushCell();
      if (rows.length > maxRecords) throw new Error('CSV supports at most 1,000 data records.');
      rows.push({ line: rowLine, cells });
    }
    cells = [];
    rowHasInput = false;
  }
  function malformed() { throw new Error('Malformed CSV near line ' + line + '.'); }
  for (let i = 0; i < csv.length; i++) {
    const character = csv[i];
    const eol = character === '\r' && csv[i + 1] === '\n' ? '\r\n' : /[\r\n]/.test(character) ? character : '';
    if (eol) {
      if (state === 'quoted') cell += eol;
      else flushRow();
      line++;
      if (state !== 'quoted') rowLine = line;
      i += eol.length - 1;
      continue;
    }
    rowHasInput = true;
    if (character === '"') {
      if (state === 'start') state = 'quoted';
      else if (state === 'quoted') {
        if (csv[i + 1] === '"') { cell += '"'; i++; }
        else state = 'closed';
      } else malformed();
    } else if (character === ',' && state !== 'quoted') flushCell();
    else {
      if (state === 'closed') malformed();
      if (state === 'start') state = 'bare';
      cell += character;
    }
  }
  if (state === 'quoted') malformed();
  flushRow();
  return rows;
}

const signature = (values, fields) => fields.every(field => Object.hasOwn(values, field))
  ? JSON.stringify(fields.map(key => values[key])) : undefined;

function entityRows(storage, appId, entityId) {
  const values = storage.read('entity', appId, entityId);
  if (!Array.isArray(values) || values.length > 50_000 || values.some(row =>
    !row || typeof row.id !== 'string' || !row.values || typeof row.values !== 'object' || Array.isArray(row.values))) {
    throw new Error('Cannot process CSV against an invalid entity collection.');
  }
  return values;
}

// Preview and apply use the same typed parser and private plan.
export function planEntityCsv({ app, entityId, csv, storage, scope }) {
  const entity = app.entities?.find(candidate => candidate.id === entityId);
  if (!entity) throw new Error('Choose a declared entity.');
  const [head, ...rows] = readCsv(csv);
  const fields = new Map(entity.fields.map(field => [field.id, field]));
  const columns = head?.cells ?? [];
  if (columns.some(column => isCalculated(fields.get(column)))) {
    throw new Error('CSV input cannot include calculated field IDs.');
  }
  if (!columns.length || columns.some(column => !fields.has(column)) || new Set(columns).size !== columns.length) {
    throw new Error('CSV headers must be distinct declared entity field IDs.');
  }
  const snapshots = new Map();
  const readRaw = collection => {
    if (!snapshots.has(collection)) snapshots.set(collection, entityRows(storage, app.id, collection));
    return snapshots.get(collection);
  };
  const active = new Map();
  const readEntity = collection => {
    if (!active.has(collection)) active.set(collection, activeEntityRows(readRaw(collection)));
    return active.get(collection);
  };
  const existing = readRaw(entityId);
  const keys = (entity.unique ?? []).map(fields => ({
    fields, seen: new Set(existing.map(row => signature(row.values, fields)).filter(value => value !== undefined))
  }));
  const accepted = [];
  const report = { app: app.id, entity: entityId, rows: rows.length, accepted: 0, rejected: 0, examples: [] };
  const reject = (line, code, detail) => {
    report.rejected++;
    if (report.examples.length < rowExamples) report.examples.push({ line, code, ...detail });
  };
  for (const row of rows) {
    if (row.cells.length !== columns.length) { reject(row.line, 'column-count'); continue; }
    const cells = row.cells.map(value => value.trim());
    const wrongCurrency = columns.findIndex((key, index) => fields.get(key).type === 'money' &&
      cells[index] && !cells[index].startsWith(fields.get(key).currency + ' '));
    if (wrongCurrency !== -1) {
      reject(row.line, 'money-currency', { field: columns[wrongCurrency] });
      continue;
    }
    const form = new URLSearchParams(columns.map((key, index) => [
      key, fields.get(key).type === 'money' && cells[index] ? cells[index].slice(4) : row.cells[index]
    ]));
    if (columns.some((key, index) => fields.get(key).type === 'money' &&
      cells[index] && !form.get(key)?.trim())) { reject(row.line, 'invalid-value'); continue; }
    const parsed = readEntityForm(entity, form, readEntity);
    if (parsed.error) { reject(row.line, 'invalid-value', { message: parsed.error }); continue; }
    const unique = keys.map(({ fields, seen }) => ({ fields, seen, key: signature(parsed.values, fields) }));
    const duplicate = unique.find(x => x.key !== undefined && x.seen.has(x.key));
    if (duplicate) { reject(row.line, 'duplicate', { fields: duplicate.fields }); continue; }
    if (existing.length + accepted.length >= maxRecords) { reject(row.line, 'collection-full'); continue; }
    for (const { seen, key } of unique) if (key !== undefined) seen.add(key);
    accepted.push(parsed.values);
  }
  report.accepted = accepted.length;
  report.digest = fingerprint({ scope, app, entityId, csv, data: [...snapshots] });
  return { report, existing, accepted };
}

export function previewEntityCsv(options) {
  return planEntityCsv(options).report;
}

// Offline only: the caller must stop other writers and provide the same
// canonical store scope used for the preview. The single save is atomic
// for the file adapter, not a transaction across concurrent writers.
export function applyEntityCsv({ expectedDigest, acceptValid = false, ...options }) {
  if (typeof options.scope !== 'string' || !options.scope.trim() ||
    typeof expectedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedDigest) ||
    typeof acceptValid !== 'boolean') {
    throw new TypeError('CSV apply requires the preview digest and the same store scope.');
  }
  const { report, existing, accepted } = planEntityCsv(options);
  if (expectedDigest !== report.digest) {
    throw new Error('The CSV, entity data, or definition changed. Run the dry run again.');
  }
  const blocked = report.rejected > 0 && !acceptValid;
  if (blocked || !accepted.length) return { ...report, imported: 0, blocked };
  const rows = accepted.map(values => ({ id: randomUUID(), values }));
  options.storage.save('entity', options.app.id, options.entityId, [...existing, ...rows]);
  return { ...report, imported: rows.length, blocked: false };
}

const quoteCsv = value => '"' + value.replaceAll('"', '""') + '"';

// Quoting preserves CSV structure but does not disable spreadsheet formulas.
const startsLikeFormula = text => /^[\t\r\n]/.test(text) ||
  /^[=+@-]/.test(text.normalize('NFKC').replace(/^[\p{White_Space}\p{Cc}\p{Cf}]+/u, ''));

export function exportEntityCsv({ app, entityId, storage, rawForImport = false }) {
  const entity = app.entities?.find(candidate => candidate.id === entityId);
  if (!entity) throw new Error('Choose a declared entity.');
  if (typeof rawForImport !== 'boolean') throw new TypeError('Choose a valid CSV export mode.');
  const fields = entity.fields.filter(field => !isCalculated(field));
  const rows = activeEntityRows(entityRows(storage, app.id, entityId));
  if (fields.length > maxColumns || rows.length > maxRecords) {
    throw new Error('CSV supports at most 100 columns and 1,000 data records.');
  }
  const header = fields.map(field => quoteCsv(field.id)).join(',') + '\r\n';
  const lines = [header];
  let bytes = Buffer.byteLength(header);
  for (const [index, row] of rows.entries()) {
    const cells = fields.map(field => {
      const at = ' in CSV record ' + (index + 1) + ', field ' + field.id + '.';
      if (!Object.hasOwn(row.values, field.id)) {
        if (field.required && !Object.hasOwn(field, 'default')) throw new Error('Missing required value' + at);
        return '""';
      }
      const value = row.values[field.id];
      const valid = field.type === 'reference'
        ? typeof value === 'string' && value.trim().length > 0 && value.length <= referenceInputLimit
        : validEntityValue(field.type, value, field);
      if (!valid || (typeof value === 'string' && value.includes('\0'))) throw new Error('Invalid stored value' + at);
      const cell = field.type === 'money' ? field.currency + ' ' + value : String(value);
      if (!rawForImport && typeof value === 'string' && startsLikeFormula(cell)) {
        throw new Error('Spreadsheet formula-like text' + at + ' Use --raw-for-import only for machine import.');
      }
      return quoteCsv(cell);
    });
    const line = cells.join(',') + '\r\n';
    bytes += Buffer.byteLength(line);
    if (bytes > maxEntityCsvBytes) throw new Error('CSV must be at most 2 MiB.');
    lines.push(line);
  }
  return { csv: lines.join(''), rows: rows.length };
}
