import { formatCurrency } from './data-semantics.mjs';
import { recordLabel } from './entities.mjs';
import { referenceInputLimit, workflowTextLimit } from './form-limits.mjs';
import { fail, id, list, shape, text } from './validation.mjs';

export function validateWorkflowTextFields(block, at) {
  if (!Object.hasOwn(block, 'textFields')) return;
  list(block.textFields, at + '.textFields');
  if (block.textFields.length > 8) fail(at + ': at most 8 workflow text fields');
  const seen = new Set(['text', 'current', 'next', 'approved', ...(block.numberFields ?? []).map(field => field.id)]);
  for (const field of block.textFields) {
    shape(field, ['id', 'label', 'required', 'choices'], at + '.textField');
    id(field.id, at + '.textField.id'); text(field.label, at + '.textField.label');
    if (seen.has(field.id)) fail(at + ': reserved or duplicate text field');
    seen.add(field.id);
    if (Object.hasOwn(field, 'required') && typeof field.required !== 'boolean') fail(at + ': required must be true or false');
    if (Object.hasOwn(field, 'choices')) {
      list(field.choices, at + '.choices');
      if (field.choices.length > 20 || new Set(field.choices).size !== field.choices.length) fail(at + ': invalid or duplicate text choices');
      for (const choice of field.choices) {
        text(choice, at + '.choice', workflowTextLimit);
        if (choice !== choice.trim()) fail(at + ': choice must not have leading or trailing whitespace');
      }
    }
  }
}

export function readWorkflowTextFields(block, data) {
  const entries = [];
  for (const field of block.textFields ?? []) {
    const raw = data.get(field.id)?.trim();
    if (!raw) {
      if (field.required) return { field: field.id, error: field.label + ' is required.',
        messageId: 'validation.fieldRequired', messageParams: { field: field.label } };
      continue;
    }
    if (raw.length > workflowTextLimit || (field.choices && !field.choices.includes(raw))) {
      return { field: field.id, error: field.label + ' must use an allowed value.',
        messageId: 'validation.fieldAllowedValue', messageParams: { field: field.label } };
    }
    entries.push([field.id, raw]);
  }
  return { values: Object.fromEntries(entries) };
}

export function validateWorkflowReferences(block, at, states) {
  if (Object.hasOwn(block, 'referenceFields')) {
    list(block.referenceFields, at + '.referenceFields');
    if (block.referenceFields.length > 8) fail(at + ': at most 8 workflow reference fields');
    const used = new Set(['text', 'current', 'next', 'approved', ...workflowFields(block, false).map(field => field.id)]);
    for (const field of block.referenceFields) {
      shape(field, ['id', 'label', 'target', 'required'], at + '.referenceField');
      id(field.id, at + '.referenceField.id'); text(field.label, at + '.referenceField.label');
      id(field.target, at + '.referenceField.target');
      if (used.has(field.id)) fail(at + ': reserved or duplicate workflow field');
      used.add(field.id);
      if (Object.hasOwn(field, 'required') && typeof field.required !== 'boolean') fail(at + ': required must be true or false');
    }
  }
  if (!Object.hasOwn(block, 'exclusiveActive')) return;
  const policy = block.exclusiveActive;
  shape(policy, ['field', 'states'], at + '.exclusiveActive');
  if (!block.referenceFields?.some(field => field.id === policy.field && field.required)) {
    fail(at + ': exclusiveActive requires a required reference field');
  }
  list(policy.states, at + '.exclusiveActive.states');
  if (policy.states.some(state => !states.has(state)) || new Set(policy.states).size !== policy.states.length) {
    fail(at + ': exclusiveActive requires distinct declared states');
  }
  if (block.durable?.timers) fail(at + ': exclusiveActive does not support automatic timers');
}

export function readWorkflowReferences(block, data, readEntity) {
  const entries = [];
  for (const field of block.referenceFields ?? []) {
    const raw = data.get(field.id)?.trim();
    if (!raw) {
      if (field.required) return { field: field.id, error: field.label + ' is required.',
        messageId: 'validation.fieldRequired', messageParams: { field: field.label } };
      continue;
    }
    if (raw.length > referenceInputLimit || !readEntity(field.target).some(row => row.id === raw)) {
      return { field: field.id, error: field.label + ' must point to an existing record.',
        messageId: 'validation.fieldExistingRecord', messageParams: { field: field.label } };
    }
    entries.push([field.id, raw]);
  }
  return { values: Object.fromEntries(entries) };
}

export function checkExclusiveActive(block, candidate, rows) {
  const policy = block.exclusiveActive;
  if (!policy || !policy.states.includes(candidate.state)) return;
  const reference = candidate.values?.[policy.field];
  if (rows.some(row => row.id !== candidate.id && policy.states.includes(row.state) && row.values?.[policy.field] === reference)) {
    return { status: 409, messageId: 'validation.exclusiveActive',
      message: 'This record already has an active work item. Use the existing item.' };
  }
}

export const workflowFields = (block, includeReferences = true) =>
  [...(includeReferences ? block?.referenceFields ?? [] : []), ...(block?.textFields ?? []), ...(block?.numberFields ?? [])];

export function workflowValue(field, value, { locale, readEntity, entities }) {
  if (value === undefined) return '—';
  if (field.target) {
    const target = entities.get(field.target);
    const row = target && readEntity(field.target).find(record => record.id === value);
    return row ? recordLabel(row, target) : locale.msg('entity.unavailableRecord');
  }
  if (typeof value === 'number') return field.currency ? formatCurrency(value, field.currency, locale.lang) : locale.number(value);
  return field.choices ? locale.t(value) : value;
}
