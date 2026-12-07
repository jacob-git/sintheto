import { computeEntityValues } from './data-semantics.mjs';
import { readEntityForm } from './entities.mjs';
import { fingerprint } from './fingerprint.mjs';

export const maxCsvBytes = 256 * 1024;
const maxCsvRows = 1001; // Header plus up to 1,000 entity rows.
const limit = 1000;

export function parseCsv(rawText) {
  if (typeof rawText !== 'string') throw new Error('Enter CSV data to preview.');
  if (Buffer.byteLength(rawText, 'utf8') > maxCsvBytes) {
    throw new Error('CSV input exceeds the 256 KiB limit.');
  }
  let source = rawText.startsWith('\ufeff') ? rawText.slice(1) : rawText;
  if (!source.trim()) throw new Error('CSV input is empty.');

  const records = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let justClosedQuote = false;
  let line = 1;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          justClosedQuote = true;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (justClosedQuote) {
      if (ch === ',') {
        row.push(field);
        field = '';
        justClosedQuote = false;
        continue;
      }
      if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && source[i + 1] === '\n') i++;
        row.push(field);
        records.push({ line, fields: row });
        if (records.length > maxCsvRows) throw new Error('CSV input exceeds 1,000 data rows.');
        row = [];
        field = '';
        justClosedQuote = false;
        line++;
        continue;
      }
      throw new Error('Malformed CSV at row ' + line + ': unexpected character after closing quote.');
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === '"') {
      throw new Error('Malformed CSV at row ' + line + ': unexpected quote in unquoted field.');
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') {
        records.push({ line, fields: row });
        if (records.length > maxCsvRows) throw new Error('CSV input exceeds 1,000 data rows.');
      }
      row = [];
      field = '';
      line++;
    } else {
      field += ch;
    }
  }
  if (inQuotes) throw new Error('Malformed CSV at row ' + line + ': unclosed quote.');
  if (row.length > 0 || field !== '' || justClosedQuote) {
    row.push(field);
    records.push({ line, fields: row });
    if (records.length > maxCsvRows) throw new Error('CSV input exceeds 1,000 data rows.');
  }
  return records;
}

function csvCell(value) {
  if (value === undefined || value === null) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function serializeEntityCsv(entity, rows, { includeArchived = false, includeComputed = false } = {}) {
  const activeRows = includeArchived ? rows : rows.filter(row => !row.archivedAt);
  const computed = includeComputed ? (entity.computed ?? []) : [];
  const fields = [...entity.fields, ...computed];
  const headers = [...fields.map(field => field.id), ...(includeArchived ? ['archivedAt'] : [])];
  const lines = [headers.map(csvCell).join(',')];
  for (const row of activeRows) {
    const view = computed.length ? computeEntityValues(entity, row) : (row.values ?? {});
    const cells = fields.map(field => {
      const val = view[field.id];
      return field.type === 'boolean' && typeof val === 'boolean' ? String(val) : val;
    });
    if (includeArchived) cells.push(row.archivedAt ?? '');
    lines.push(cells.map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function previewEntityCsvImport(entity, rawText, existingRows, { readEntity }) {
  let records;
  try { records = parseCsv(rawText); }
  catch (error) { return { parseError: error.message }; }
  if (records.length < 2) return { parseError: 'CSV must include a header row and at least one data row.' };

  const headers = records[0].fields.map(name => name.trim());
  const byId = new Map(entity.fields.map(field => [field.id, field]));
  const computedIds = new Set((entity.computed ?? []).map(field => field.id));
  const seenHeaders = new Set();
  for (const name of headers) {
    if (computedIds.has(name)) {
      return { parseError: 'Computed field "' + name + '" is calculated automatically and cannot be imported.' };
    }
    if (!name || !byId.has(name)) {
      return { parseError: 'CSV header contains unknown field "' + name + '".' };
    }
    if (seenHeaders.has(name)) {
      return { parseError: 'CSV header repeats field "' + name + '".' };
    }
    seenHeaders.add(name);
  }
  const missingRequired = entity.fields
    .filter(field => field.required && !Object.hasOwn(field, 'default') && !seenHeaders.has(field.id))
    .map(field => field.id);
  if (missingRequired.length) {
    return { parseError: 'CSV is missing required field column(s): ' + missingRequired.join(', ') + '.' };
  }

  const activeExisting = existingRows.filter(row => !row.archivedAt);
  const valid = [];
  const duplicates = [];
  const rejected = [];

  for (const record of records.slice(1)) {
    if (record.fields.length !== headers.length) {
      rejected.push({ line: record.line, message: 'Expected ' + headers.length + ' column(s), found ' + record.fields.length + '.' });
      continue;
    }
    const form = new URLSearchParams();
    for (let i = 0; i < headers.length; i++) form.set(headers[i], record.fields[i]);
    const parsed = readEntityForm(entity, form, readEntity);
    if (parsed.error) {
      rejected.push({ line: record.line, message: parsed.error });
      continue;
    }
    let dup = null;
    for (const key of entity.unique ?? []) {
      if (key.some(field => !Object.hasOwn(parsed.values, field))) continue;
      const inExisting = activeExisting.some(row => key.every(field => row.values[field] === parsed.values[field]));
      const inBatch = valid.some(item => key.every(field => item.values[field] === parsed.values[field]));
      if (inExisting || inBatch) {
        const labels = key.map(id => byId.get(id).label);
        dup = 'Duplicate combination for ' + labels.join(' and ') + (inExisting ? ' (already exists).' : ' (repeated in CSV).');
        break;
      }
    }
    if (dup) duplicates.push({ line: record.line, message: dup });
    else valid.push({ line: record.line, values: parsed.values });
  }

  const remainingCapacity = Math.max(0, limit - existingRows.length);
  const limitExceeded = valid.length > remainingCapacity;
  const digest = fingerprint({
    entityId: entity.id,
    existingRevision: fingerprint(existingRows),
    valid: valid.map(item => item.values)
  });

  return {
    totalRows: records.length - 1,
    valid,
    duplicates,
    rejected,
    limitExceeded,
    remainingCapacity,
    digest
  };
}
