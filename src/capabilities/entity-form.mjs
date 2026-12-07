import { isCalculated, projectEntityValues } from '../entity-calculation.mjs';
import { moneyInputLimit } from '../money.mjs';
import { createEntityOperations } from '../entity-operations.mjs';
import { entityTextLimit } from '../form-limits.mjs';
import { esc } from '../render.mjs';
import { fail, id, shape, text } from '../validation.mjs';

import { recordLabel } from '../entities.mjs';
export { recordLabel };

function control(field, { entities, readEntity }, value) {
  const shared = ' name="' + field.id + '"';
  const required = field.required && !Object.hasOwn(field, 'default') ? ' required' : '';
  if (field.type === 'reference') {
    const target = entities.get(field.target);
    return '<select' + shared + required + '><option value="">Select a record</option>' +
      readEntity(field.target).map(row => '<option value="' + esc(row.id) + '"' +
        (row.id === value ? ' selected' : '') + '>' + esc(recordLabel(row, target)) + '</option>').join('') + '</select>';
  }
  if (field.type === 'boolean') {
    const defaultOption = Object.hasOwn(field, 'default') ? 'Use default' : 'Select a value';
    return '<select' + shared + required + '><option value="">' + defaultOption +
      '</option><option value="true"' + (value === true ? ' selected' : '') +
      '>Yes</option><option value="false"' + (value === false ? ' selected' : '') + '>No</option></select>';
  }
  const inputType = ['number', 'date', 'time'].includes(field.type) ? field.type : 'text';
  const inputRules = field.type === 'money' ? ' inputmode="decimal" maxlength="' + moneyInputLimit + '"' : inputType === 'number' ? ' step="any"' : inputType === 'text' ? ' maxlength="' + entityTextLimit + '"' : '';
  const placeholder = Object.hasOwn(field, 'default') ? ' placeholder="' + esc(field.default) + '"' : '';
  const saved = value === undefined ? '' : ' value="' + esc(value) + '"';
  return '<input type="' + inputType + '"' + shared + required + inputRules + placeholder + saved + '>';
}

export function renderEntityFields(entity, context, values = {}) {
  return entity.fields.filter(field => !isCalculated(field)).map(field => '<label>' + esc(field.label + (field.type === 'money' ? ' (' + field.currency + ')' : '')) + ' ' + control(field, context,
    Object.hasOwn(values, field.id) ? values[field.id] : undefined) + '</label>').join('');
}

export function entityDisplayText(field, value, { entities, readEntity }) {
  if (value === undefined) return field.type === 'reference' && !field.required ? 'Unassigned' : '';
  if (field.type === 'money') return field.currency + ' ' + value;
  if (field.type !== 'reference') return String(value);
  const related = readEntity(field.target).find(parent => parent.id === value);
  return related ? String(recordLabel(related, entities.get(field.target))) : 'Unavailable record';
}

export function entityDisplayValue(field, value, context) {
  return esc(entityDisplayText(field, value, context));
}

export const entityFormCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'entity'], at);
    text(block.heading, at + '.heading');
    id(block.entity, at + '.entity');
  },
  validateLinks(block, { entities, at }) {
    if (!entities.has(block.entity)) fail(at + ': entity must be declared in this app');
  },
  render(block, context) {
    const { appId, appPrefix = '', entities, readEntity } = context;
    const entity = entities.get(block.entity);
    const input = renderEntityFields(entity, context);
    const project = projectEntityValues(entity);
    const rows = readEntity(entity.id).map(row => {
      const values = project(row.values);
      return '<li>' + entity.fields.map(field => entityDisplayValue(field, values[field.id], context)).filter(Boolean).join(' · ') + '</li>';
    }).join('');
    return '<section><h2>' + esc(block.heading) + '</h2><form class="entity-entry" method="post" action="' + appPrefix + '/' + appId + '/' +
      block.id + '">' + input + '<button type="submit">Create record</button></form>' +
      (rows ? '<ul class="entity-saved">' + rows + '</ul>' : '<p class="empty-state">No records yet.</p>') + '</section>';
  },
  action(block, context) {
    if (context.segments.length) return { status: 404, message: 'Route not found.' };
    const result = createEntityOperations(context).create(block.entity, context.data);
    return result.status ? result : undefined;
  }
};
