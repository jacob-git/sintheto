import { computeEntityValues, parseDecimalValue } from './data-semantics.mjs';
import { validEntityValue } from './entities.mjs';
import { esc } from './render.mjs';
import { sinthetoMark } from './ui-design.mjs';
import { fail, id, shape, text } from './validation.mjs';

export const mappingConversions = Object.freeze(['none', 'trim', 'number', 'boolean', 'date', 'lowercase', 'uppercase']);
const duplicatePolicies = new Set(['update', 'skip', 'flag']);
const decisionActions = new Set(['skip', 'update', 'create', 'override']);

function sourceSchemaOf(operation) {
  return operation?.rows ?? operation?.result ?? null;
}

export function validateConnectorMapping(mapping, { connector, operation, entity } = {}) {
  shape(mapping, ['id', 'connector', 'operation', 'entity', 'matchOn', 'onDuplicate', 'fields'], 'mapping');
  id(mapping.id, 'mapping.id');
  id(mapping.connector, 'mapping.connector');
  id(mapping.operation, 'mapping.operation');
  id(mapping.entity, 'mapping.entity');

  if (!connector || !operation) fail('mapping references an unknown connector or operation');
  const sourceSchema = sourceSchemaOf(operation);
  if (!sourceSchema || !Object.keys(sourceSchema).length) fail('connector operation declares no output fields to map');
  if (!entity || entity.id !== mapping.entity) fail('mapping.entity must refer to an entity in this blueprint');

  const onDuplicate = mapping.onDuplicate ?? 'flag';
  if (!duplicatePolicies.has(onDuplicate)) fail('mapping.onDuplicate must be update, skip, or flag');

  shape(mapping.matchOn, ['sourceField', 'targetField'], 'mapping.matchOn');
  id(mapping.matchOn.sourceField, 'mapping.matchOn.sourceField');
  id(mapping.matchOn.targetField, 'mapping.matchOn.targetField');
  if (!Object.hasOwn(sourceSchema, mapping.matchOn.sourceField)) {
    fail('mapping.matchOn.sourceField "' + mapping.matchOn.sourceField + '" is not declared by the connector operation');
  }
  const targetFieldMap = new Map(entity.fields.map(field => [field.id, field]));
  const computedIds = new Set((entity.computed ?? []).map(field => field.id));
  if (computedIds.has(mapping.matchOn.targetField) || !targetFieldMap.has(mapping.matchOn.targetField)) {
    fail('mapping.matchOn.targetField "' + mapping.matchOn.targetField + '" must be an editable field on ' + entity.id);
  }

  if (!Array.isArray(mapping.fields) || !mapping.fields.length || mapping.fields.length > 100) {
    fail('mapping.fields must contain 1 to 100 field mappings');
  }
  const seenTargets = new Set();
  const normalizedFields = mapping.fields.map((entry, index) => {
    const at = 'mapping.fields[' + index + ']';
    shape(entry, ['source', 'target', 'convert', 'required', 'defaultValue'], at);
    id(entry.source, at + '.source');
    id(entry.target, at + '.target');
    if (!Object.hasOwn(sourceSchema, entry.source)) fail(at + ': unknown source field "' + entry.source + '"');
    if (computedIds.has(entry.target)) fail(at + ': computed field "' + entry.target + '" cannot be a mapping target');
    if (!targetFieldMap.has(entry.target)) fail(at + ': unknown target field "' + entry.target + '"');
    if (seenTargets.has(entry.target)) fail(at + ': duplicate target field "' + entry.target + '"');
    seenTargets.add(entry.target);
    const convert = entry.convert ?? 'none';
    if (!mappingConversions.includes(convert)) fail(at + ': unsupported conversion "' + convert + '"');
    if (Object.hasOwn(entry, 'required') && typeof entry.required !== 'boolean') {
      fail(at + ': required must be true or false');
    }
    if (Object.hasOwn(entry, 'defaultValue') && entry.defaultValue !== undefined && entry.defaultValue !== null) {
      const targetMeta = targetFieldMap.get(entry.target);
      if (typeof entry.defaultValue !== 'string' && !validEntityValue(targetMeta.type, entry.defaultValue)) {
        fail(at + ': defaultValue is invalid for ' + targetMeta.type);
      }
    }
    return Object.freeze({
      source: entry.source,
      target: entry.target,
      convert,
      ...(Object.hasOwn(entry, 'required') ? { required: entry.required } : {}),
      ...(Object.hasOwn(entry, 'defaultValue') ? { defaultValue: entry.defaultValue } : {})
    });
  });

  if (!seenTargets.has(mapping.matchOn.targetField)) {
    fail('mapping.fields must include the matchOn targetField "' + mapping.matchOn.targetField + '"');
  }

  return Object.freeze({
    id: mapping.id,
    connector: mapping.connector,
    operation: mapping.operation,
    entity: mapping.entity,
    onDuplicate,
    matchOn: Object.freeze({
      sourceField: mapping.matchOn.sourceField,
      targetField: mapping.matchOn.targetField
    }),
    fields: Object.freeze(normalizedFields)
  });
}

function convertValue(raw, convert, targetField) {
  if (raw === undefined || raw === null || raw === '') return { missing: true, value: undefined };
  if (convert === 'none') return { missing: false, value: raw };
  if (convert === 'trim') return { missing: false, value: String(raw).trim() };
  if (convert === 'lowercase') return { missing: false, value: String(raw).trim().toLowerCase() };
  if (convert === 'uppercase') return { missing: false, value: String(raw).trim().toUpperCase() };
  if (convert === 'number') {
    const rawStr = typeof raw === 'number' ? String(raw) : String(raw).trim();
    const parsed = parseDecimalValue(rawStr, { currency: targetField.currency, label: targetField.label });
    if (parsed.error) return { missing: false, error: parsed.error };
    return { missing: false, value: parsed.value };
  }
  if (convert === 'boolean') {
    if (typeof raw === 'boolean') return { missing: false, value: raw };
    const normalized = String(raw).trim().toLowerCase();
    if (['true', '1', 'yes'].includes(normalized)) return { missing: false, value: true };
    if (['false', '0', 'no'].includes(normalized)) return { missing: false, value: false };
    return { missing: false, error: targetField.label + ' must be a boolean (true/false or yes/no).' };
  }
  if (convert === 'date') {
    const rawStr = String(raw).trim();
    const datePart = /^\d{4}-\d{2}-\d{2}/.exec(rawStr)?.[0] ?? rawStr;
    if (!validEntityValue('date', datePart)) return { missing: false, error: targetField.label + ' must be a valid YYYY-MM-DD date.' };
    return { missing: false, value: datePart };
  }
  return { missing: false, value: raw };
}

function coerceOverride(rawValue, targetField) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return { missing: true, value: undefined };
  if (targetField.type === 'number') {
    const rawStr = typeof rawValue === 'number' ? String(rawValue) : String(rawValue).trim();
    const parsed = parseDecimalValue(rawStr, { currency: targetField.currency, label: targetField.label });
    return parsed.error ? { error: parsed.error } : { value: parsed.value };
  }
  if (targetField.type === 'boolean') return convertValue(rawValue, 'boolean', targetField);
  if (targetField.type === 'date') return convertValue(rawValue, 'date', targetField);
  return { value: typeof rawValue === 'string' ? rawValue.trim() : rawValue };
}

export function previewConnectorMapping(mapping, sourceRows = [], existingRecords = [], { entity, decisions = {} } = {}) {
  if (!Array.isArray(sourceRows)) fail('Representative sourceRows must be a list.');
  if (!entity || !Array.isArray(entity.fields)) fail('Destination entity definition is required.');
  const fieldMap = new Map(entity.fields.map(field => [field.id, field]));
  const matchTarget = mapping.matchOn.targetField;

  const existingByKey = new Map();
  for (const record of existingRecords ?? []) {
    if (record?.archivedAt) continue;
    const val = record?.values ? record.values[matchTarget] : record?.[matchTarget];
    if (val !== undefined && val !== null && val !== '') {
      existingByKey.set(String(val), record.id ?? String(val));
    }
  }

  const seenBatchKeys = new Set();
  const rows = [];
  const summary = { total: sourceRows.length, create: 0, update: 0, skip: 0, duplicate: 0, rejected: 0 };
  const readyRecords = [];

  for (let i = 0; i < sourceRows.length; i++) {
    const rowKey = String(i);
    const sourceRow = sourceRows[i] && typeof sourceRows[i] === 'object' ? sourceRows[i] : {};
    const decision = decisions[rowKey];
    if (decision && !decisionActions.has(decision.action)) {
      fail('Unsupported mapping reconciliation action: ' + decision.action);
    }

    const values = Object.create(null);
    const errors = [];
    const notes = [];

    for (const fieldSpec of mapping.fields) {
      const targetMeta = fieldMap.get(fieldSpec.target);
      const hasOverride = decision?.action === 'override' && decision.overrides && Object.hasOwn(decision.overrides, fieldSpec.target);
      let converted;
      if (hasOverride) {
        converted = coerceOverride(decision.overrides[fieldSpec.target], targetMeta);
      } else {
        const raw = Object.hasOwn(sourceRow, fieldSpec.source) ? sourceRow[fieldSpec.source] : undefined;
        converted = convertValue(raw, fieldSpec.convert ?? 'none', targetMeta);
        if (converted.missing) {
          const fallback = Object.hasOwn(fieldSpec, 'defaultValue') && fieldSpec.defaultValue !== '' && fieldSpec.defaultValue !== undefined
            ? fieldSpec.defaultValue
            : (Object.hasOwn(targetMeta, 'default') ? targetMeta.default : undefined);
          if (fallback !== undefined && fallback !== null && fallback !== '') {
            converted = coerceOverride(fallback, targetMeta);
            notes.push(fieldSpec.target + ' defaulted to ' + JSON.stringify(converted.value));
          }
        }
      }

      if (converted.error) {
        errors.push(converted.error);
        continue;
      }
      if (converted.missing || converted.value === undefined) {
        const isRequired = fieldSpec.required ?? Boolean(targetMeta.required);
        if (isRequired) errors.push(targetMeta.label + ' is required.');
        continue;
      }
      if (!validEntityValue(targetMeta.type, converted.value)) {
        errors.push(targetMeta.label + ' must be a valid ' + targetMeta.type + '.');
        continue;
      }
      if (targetMeta.type === 'number' && targetMeta.currency) {
        const check = parseDecimalValue(String(converted.value), { currency: targetMeta.currency, label: targetMeta.label });
        if (check.error) {
          errors.push(check.error);
          continue;
        }
        values[fieldSpec.target] = check.value;
      } else {
        values[fieldSpec.target] = converted.value;
      }
    }

    for (const targetMeta of entity.fields) {
      if (targetMeta.required && !Object.hasOwn(values, targetMeta.id)) {
        if (Object.hasOwn(targetMeta, 'default')) values[targetMeta.id] = targetMeta.default;
        else if (!mapping.fields.some(item => item.target === targetMeta.id)) {
          errors.push(targetMeta.label + ' is required by ' + entity.label + ' and is not mapped.');
        }
      }
    }

    const computedValues = entity.computed?.length ? computeEntityValues(entity, { values }) : values;
    let status;
    let matchedRecordId = null;

    if (decision?.action === 'skip') {
      status = 'skip';
      notes.push('Skipped by operator reconciliation.');
    } else if (errors.length) {
      status = 'rejected';
    } else {
      const matchVal = values[matchTarget];
      const matchKey = matchVal === undefined || matchVal === null ? '' : String(matchVal);
      if (matchKey && existingByKey.has(matchKey)) {
        matchedRecordId = existingByKey.get(matchKey);
        if (decision?.action === 'update' || mapping.onDuplicate === 'update') {
          status = 'update';
        } else if (decision?.action === 'create') {
          status = 'create';
        } else if (mapping.onDuplicate === 'skip') {
          status = 'skip';
        } else {
          status = 'duplicate';
          notes.push('Matches existing record "' + matchedRecordId + '" on ' + matchTarget + '.');
        }
      } else if (matchKey && seenBatchKeys.has(matchKey)) {
        if (decision?.action === 'create') {
          status = 'create';
        } else if (decision?.action === 'update') {
          status = 'update';
        } else if (mapping.onDuplicate === 'skip') {
          status = 'skip';
        } else {
          status = 'duplicate';
          notes.push('Duplicates an earlier row in this batch for ' + matchTarget + ' "' + matchKey + '".');
        }
      } else {
        status = 'create';
      }
      if (matchKey && (status === 'create' || status === 'update' || status === 'duplicate')) {
        seenBatchKeys.add(matchKey);
      }
    }

    summary[status]++;
    if (status === 'create' || status === 'update') {
      readyRecords.push({ rowIndex: i, action: status, matchedRecordId, values: computedValues });
    }
    rows.push({ rowIndex: i, rowKey, source: sourceRow, values: computedValues, status, matchedRecordId, errors, notes, decision: decision ?? null });
  }

  return {
    ok: summary.rejected === 0 && summary.duplicate === 0,
    summary,
    rows,
    readyRecords
  };
}

export function renderMappingStudioPage({ route, css, version, draft, connectors = [], state, preview, error, notice }) {
  const entities = draft?.entities ?? [];
  const selectedConnector = connectors.find(item => item.name === state.connector) ?? connectors[0];
  const ops = selectedConnector ? Object.entries(selectedConnector.operations) : [];
  const selectedOpEntry = ops.find(([opId]) => opId === state.operation) ?? ops[0];
  const sourceSchema = selectedOpEntry ? (selectedOpEntry[1].rows ?? selectedOpEntry[1].result ?? {}) : {};
  const sourceFields = Object.entries(sourceSchema);
  const selectedEntity = entities.find(item => item.id === state.entity) ?? entities[0];
  const targetFields = selectedEntity ? selectedEntity.fields : [];

  const emptyState = !draft
    ? '<section class="card"><h2>Open a blueprint draft first</h2><p>Create or open an app blueprint with at least one entity before configuring an external data mapping.</p></section>'
    : !entities.length
      ? '<section class="card"><h2>No entities declared in "' + esc(draft.title) + '"</h2><p>Add an entity in <a href="' + route + '/structure">Edit structure</a> before mapping external records.</p></section>'
      : !connectors.length
        ? '<section class="card"><h2>No connector operations installed</h2><p>Install a connector pack on this host before configuring a data mapping.</p></section>'
        : '';

  const schemaSection = selectedOpEntry && selectedEntity ? '<section class="card"><h2>Declared source and destination fields</h2>' +
    '<div class="grid"><div><h3>Source: ' + esc(selectedConnector.name + '.' + selectedOpEntry[0]) + '</h3><ul>' +
    sourceFields.map(([name, spec]) => '<li><code>' + esc(name) + '</code> (' + esc(typeof spec === 'string' ? spec : spec.type) + ')</li>').join('') +
    '</ul></div><div><h3>Destination entity: ' + esc(selectedEntity.label) + '</h3><ul>' +
    targetFields.map(field => '<li><code>' + esc(field.id) + '</code>: ' + esc(field.label) + ' (' + esc(field.type) +
      (field.required ? ', required' : '') + ')</li>').join('') +
    '</ul></div></div></section>' : '';

  const rowsCount = Math.max(targetFields.length, state.fields?.length ?? 0, 1);
  const mappingForm = !emptyState ? '<section class="card"><h2>Configure and preview mapping</h2>' +
    '<form method="post" action="' + route + '/mapping/preview">' +
    '<input type="hidden" name="revision" value="' + esc(version) + '">' +
    '<input type="hidden" name="mappingId" value="' + esc(state.id || 'external-sync') + '">' +
    '<input type="hidden" name="fieldCount" value="' + rowsCount + '">' +
    '<label for="connectorOp">Connector operation</label><select id="connectorOp" name="connectorOp">' +
    connectors.flatMap(conn => Object.keys(conn.operations).map(opId => {
      const value = conn.name + '.' + opId;
      const current = selectedConnector.name + '.' + selectedOpEntry[0];
      return '<option value="' + esc(value) + '"' + (value === current ? ' selected' : '') + '>' + esc(value) + '</option>';
    })).join('') + '</select>' +
    '<label for="entity">Destination entity</label><select id="entity" name="entity">' +
    entities.map(ent => '<option value="' + esc(ent.id) + '"' + (ent.id === selectedEntity.id ? ' selected' : '') + '>' + esc(ent.label) + '</option>').join('') +
    '</select>' +
    '<div class="grid"><div><label for="matchSource">Match source field</label><select id="matchSource" name="matchSource">' +
    sourceFields.map(([name]) => '<option value="' + esc(name) + '"' + (name === state.matchSource ? ' selected' : '') + '>' + esc(name) + '</option>').join('') +
    '</select></div><div><label for="matchTarget">Match entity field</label><select id="matchTarget" name="matchTarget">' +
    targetFields.map(field => '<option value="' + esc(field.id) + '"' + (field.id === state.matchTarget ? ' selected' : '') + '>' + esc(field.id) + '</option>').join('') +
    '</select></div></div>' +
    '<label for="onDuplicate">Duplicate record policy</label><select id="onDuplicate" name="onDuplicate">' +
    ['flag', 'update', 'skip'].map(policy => '<option value="' + policy + '"' + (state.onDuplicate === policy ? ' selected' : '') + '>' + esc(policy) + '</option>').join('') +
    '</select>' +
    '<h3>Field rules</h3>' +
    Array.from({ length: rowsCount }, (_, idx) => {
      const rule = state.fields?.[idx] ?? { source: sourceFields[idx]?.[0] ?? '', target: targetFields[idx]?.id ?? '', convert: 'none', defaultValue: '' };
      return '<div class="grid">' +
        '<select aria-label="Source field ' + (idx + 1) + '" name="source_' + idx + '"><option value="">(Unmapped)</option>' +
        sourceFields.map(([name]) => '<option value="' + esc(name) + '"' + (name === rule.source ? ' selected' : '') + '>' + esc(name) + '</option>').join('') +
        '</select>' +
        '<select aria-label="Target field ' + (idx + 1) + '" name="target_' + idx + '"><option value="">(Skip)</option>' +
        targetFields.map(field => '<option value="' + esc(field.id) + '"' + (field.id === rule.target ? ' selected' : '') + '>' + esc(field.id) + '</option>').join('') +
        '</select>' +
        '<select aria-label="Conversion ' + (idx + 1) + '" name="convert_' + idx + '">' +
        mappingConversions.map(conv => '<option value="' + conv + '"' + (conv === rule.convert ? ' selected' : '') + '>' + esc(conv) + '</option>').join('') +
        '</select>' +
        '<input aria-label="Default value ' + (idx + 1) + '" name="default_' + idx + '" placeholder="Default if empty" value="' + esc(rule.defaultValue ?? '') + '">' +
        '</div>';
    }).join('') +
    '<label for="sampleRows">Representative external records (JSON array)</label>' +
    '<textarea id="sampleRows" name="sampleRows" rows="6" required>' + esc(state.sampleRowsText) + '</textarea>' +
    '<div class="actions"><button type="submit">Preview mapping & validate</button></div>' +
    '</form></section>' : '';

  const previewSection = preview ? '<section class="card" aria-labelledby="mapping-preview-title">' +
    '<h2 id="mapping-preview-title">Mapping preview & reconciliation</h2>' +
    '<p role="status" class="' + (preview.ok ? 'recovery' : 'error') + '" data-mapping-ready="' + String(preview.ok) + '">' +
    (preview.ok
      ? 'Ready to publish: ' + preview.summary.create + ' new, ' + preview.summary.update + ' update, ' + preview.summary.skip + ' skipped.'
      : 'Validation blocked: ' + preview.summary.rejected + ' rejected and ' + preview.summary.duplicate + ' duplicate rows require reconciliation before publishing.') +
    '</p>' +
    '<table><thead><tr><th>Row</th><th>Status</th><th>Mapped values</th><th>Issues / Reconcile</th></tr></thead><tbody>' +
    preview.rows.map(row => {
      const needsAttention = row.status === 'rejected' || row.status === 'duplicate';
      const reconcileControls = needsAttention
        ? '<form class="inline-form" method="post" action="' + route + '/mapping/reconcile">' +
          '<input type="hidden" name="revision" value="' + esc(version) + '">' +
          '<input type="hidden" name="rowKey" value="' + esc(row.rowKey) + '">' +
          '<button class="secondary" type="submit" name="action" value="skip">Skip row</button>' +
          (row.status === 'duplicate' ? '<button class="secondary" type="submit" name="action" value="update">Update existing</button>' : '') +
          '</form>' +
          (row.status === 'rejected' && targetFields.length ? '<form class="inline-form" method="post" action="' + route + '/mapping/reconcile">' +
            '<input type="hidden" name="revision" value="' + esc(version) + '">' +
            '<input type="hidden" name="rowKey" value="' + esc(row.rowKey) + '">' +
            '<input type="hidden" name="action" value="override">' +
            '<select aria-label="Field to fix for row ' + (row.rowIndex + 1) + '" name="overrideField">' +
            targetFields.map(field => '<option value="' + esc(field.id) + '">' + esc(field.id) + '</option>').join('') +
            '</select>' +
            '<input aria-label="Override value for row ' + (row.rowIndex + 1) + '" name="overrideValue" placeholder="Corrected value">' +
            '<button class="secondary" type="submit">Apply fix</button></form>' : '')
        : '<span class="hint">Resolved (' + esc(row.status) + ')</span>';
      return '<tr><td>#' + (row.rowIndex + 1) + '</td><td><strong>' + esc(row.status) + '</strong></td>' +
        '<td><code>' + esc(JSON.stringify(row.values)) + '</code></td>' +
        '<td>' + (row.errors.length ? '<div class="error">' + esc(row.errors.join(' ')) + '</div>' : '') +
        (row.notes.length ? '<div class="hint">' + esc(row.notes.join(' ')) + '</div>' : '') +
        reconcileControls + '</td></tr>';
    }).join('') +
    '</tbody></table></section>' : '';

  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Data mapping | Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '">' + sinthetoMark + 'Back to Studio</a></div></header><main class="handoff">' +
    '<h1>Map external data to app records</h1><p>Preview declared source fields against app entity fields, validate conversions, and reconcile duplicate or rejected records before publishing.</p>' +
    (notice ? '<p role="status" class="recovery">' + esc(notice) + '</p>' : '') +
    (error ? '<p role="alert" class="error">' + esc(error) + '</p>' : '') +
    emptyState + schemaSection + mappingForm + previewSection + '</main></body></html>';
}
