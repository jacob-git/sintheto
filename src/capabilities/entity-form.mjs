import { copyKeepField, copySourceField, createEntityOperations } from '../entity-operations.mjs';
import { formatCurrency, roundDecimal } from '../data-semantics.mjs';
import { entityTextLimit } from '../form-limits.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

import { recordLabel } from '../entities.mjs';
export { recordLabel };

function control(field, { entities, readEntity, locale }, value) {
  const msg = locale ? locale.msg : (key => key);
  const shared = ' name="' + field.id + '"';
  const required = field.required && !Object.hasOwn(field, 'default') ? ' required' : '';
  if (field.type === 'reference') {
    const target = entities.get(field.target);
    return '<select' + shared + required + '><option value="">' + esc(locale ? msg('entity.selectRecord') : 'Select a record') + '</option>' +
      readEntity(field.target).filter(row => !row.archivedAt || row.id === value).map(row => '<option value="' + esc(row.id) + '"' +
        (row.id === value ? ' selected' : '') + '>' + esc(recordLabel(row, target)) + '</option>').join('') + '</select>';
  }
  if (field.type === 'boolean') {
    const defaultOption = locale ? msg(Object.hasOwn(field, 'default') ? 'entity.useDefault' : 'entity.selectValue') :
      (Object.hasOwn(field, 'default') ? 'Use default' : 'Select a value');
    return '<select' + shared + required + '><option value="">' + esc(defaultOption) +
      '</option><option value="true"' + (value === true ? ' selected' : '') +
      '>' + esc(locale ? msg('entity.yes') : 'Yes') + '</option><option value="false"' + (value === false ? ' selected' : '') + '>' +
      esc(locale ? msg('entity.no') : 'No') + '</option></select>';
  }
  const inputType = ['number', 'date', 'time'].includes(field.type) ? field.type : 'text';
  const inputRules = inputType === 'number' ? (field.currency ? ' step="0.01"' : ' step="any"') : inputType === 'text' ? ' maxlength="' + entityTextLimit + '"' : '';
  const placeholder = Object.hasOwn(field, 'default') ? ' placeholder="' + esc(field.default) + '"' : '';
  const saved = value === undefined ? '' : ' value="' + esc(value) + '"';
  return '<input type="' + inputType + '"' + shared + required + inputRules + placeholder + saved + '>';
}

export function renderEntityFields(entity, context, values = {}) {
  const t = context.locale?.t ?? (v => v);
  return entity.fields.map(field => '<label>' + esc(t(field.label)) + ' ' + control(field, context,
    Object.hasOwn(values, field.id) ? values[field.id] : undefined) + '</label>').join('');
}

export function entityDisplayText(field, value, { entities, readEntity, locale }) {
  if (value === undefined) return field.type === 'reference' && !field.required ? (locale ? locale.msg('entity.unassigned') : 'Unassigned') : '';
  if (field.type === 'boolean') return value ? (locale ? locale.msg('entity.yes') : 'Yes') : (locale ? locale.msg('entity.no') : 'No');
  if (field.type === 'number' && typeof value === 'number') {
    if (field.currency) return formatCurrency(value, field.currency, locale?.lang ?? 'en');
    const numeric = field.precision !== undefined ? roundDecimal(value, field.precision) : value;
    return locale ? locale.number(numeric) : String(numeric);
  }
  if (field.type === 'date' && locale) return locale.dateOnly(value);
  if (field.type !== 'reference') return String(value);
  const related = readEntity(field.target).find(parent => parent.id === value);
  return related ? String(recordLabel(related, entities.get(field.target))) : (locale ? locale.msg('entity.unavailableRecord') : 'Unavailable record');
}

export function entityDisplayValue(field, value, context) {
  return esc(entityDisplayText(field, value, context));
}

export const entityFormCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'entity', 'copyChildren'], at);
    text(block.heading, at + '.heading');
    id(block.entity, at + '.entity');
    if (Object.hasOwn(block, 'copyChildren')) {
      const copy = block.copyChildren;
      const where = at + '.copyChildren';
      shape(copy, ['label', 'entity', 'referenceField', 'omitFields', 'optionalKeepLabel'], where);
      text(copy.label, where + '.label');
      id(copy.entity, where + '.entity');
      id(copy.referenceField, where + '.referenceField');
      if (Object.hasOwn(copy, 'omitFields')) {
        list(copy.omitFields, where + '.omitFields');
        for (const field of copy.omitFields) id(field, where + '.omitFields');
        if (new Set(copy.omitFields).size !== copy.omitFields.length) fail(where + '.omitFields: duplicate field');
      }
      if (Object.hasOwn(copy, 'optionalKeepLabel')) {
        if (!copy.omitFields?.length) fail(where + ': optionalKeepLabel requires omitFields');
        text(copy.optionalKeepLabel, where + '.optionalKeepLabel');
      }
    }
  },
  validateLinks(block, { entities, at }) {
    if (!entities.has(block.entity)) fail(at + ': entity must be declared in this app');
    if (block.copyChildren) {
      const copy = block.copyChildren;
      const child = entities.get(copy.entity);
      if (!child || copy.entity === block.entity) fail(at + '.copyChildren: entity must be a different declared entity');
      const ref = child.fields.find(field => field.id === copy.referenceField);
      if (!ref || ref.type !== 'reference' || ref.target !== block.entity) {
        fail(at + '.copyChildren: referenceField must reference this form entity');
      }
      for (const key of copy.omitFields ?? []) {
        const field = child.fields.find(item => item.id === key);
        if (!field || key === copy.referenceField || (field.required && !Object.hasOwn(field, 'default'))) {
          fail(at + '.copyChildren: omitFields must name optional or defaulted child fields');
        }
      }
    }
  },
  render(block, context) {
    const { appId, appPrefix = '', entities, readEntity, locale } = context;
    const { t, msg } = locale;
    const entity = entities.get(block.entity);
    const input = renderEntityFields(entity, context);
    const saved = readEntity(entity.id).filter(row => !row.archivedAt);
    const copy = block.copyChildren;
    const copyControls = copy ? '<label>' + esc(t(copy.label)) + ' <select name="' + copySourceField +
      '"><option value="">' + esc(msg('entity.copyNone')) + '</option>' +
      saved.map(row => '<option value="' + esc(row.id) + '">' + esc(recordLabel(row, entity)) + '</option>').join('') +
      '</select></label>' + (copy.optionalKeepLabel ? '<label class="entity-checkbox"><input type="checkbox" name="' +
        copyKeepField + '" value="yes"> <span>' + esc(t(copy.optionalKeepLabel)) + '</span></label>' : '') : '';
    const rows = saved.map(row => '<li>' +
      entity.fields.map(field => entityDisplayValue(field, row.values[field.id], context)).filter(Boolean).join(' · ') +
      '</li>').join('');
    return '<section><h2>' + esc(t(block.heading)) + '</h2><form class="entity-entry" method="post" action="' + appPrefix + '/' + appId + '/' +
      block.id + '">' + input + copyControls + '<button type="submit">' + esc(msg('entity.createRecord')) + '</button></form>' +
      (rows ? '<ul class="entity-saved">' + rows + '</ul>' : '<p class="empty-state">' + esc(msg('entity.noRecords')) + '</p>') + '</section>';
  },
  action(block, context) {
    if (context.segments.length) return { status: 404, message: 'Route not found.' };
    const result = createEntityOperations(context).create(block.entity, context.data, block.copyChildren);
    return result.status ? result : undefined;
  }
};
