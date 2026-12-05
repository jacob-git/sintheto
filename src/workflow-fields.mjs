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
        text(choice, at + '.choice', 100);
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
      if (field.required) return { error: field.label + ' is required.' };
      continue;
    }
    if (raw.length > 100 || (field.choices && !field.choices.includes(raw))) return { error: field.label + ' must use an allowed value.' };
    entries.push([field.id, raw]);
  }
  return { values: Object.fromEntries(entries) };
}

export const workflowFields = block => [...(block?.textFields ?? []), ...(block?.numberFields ?? [])];

export function workflowValue(field, value, locale) {
  if (value === undefined) return '—';
  return typeof value === 'number' ? locale.number(value) : field.choices ? locale.t(value) : value;
}
