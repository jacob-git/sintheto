import { esc } from '../render.mjs';
import { computeEntityValues } from '../data-semantics.mjs';
import { allEntityFields } from '../entities.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { entityDisplayValue } from './entity-form.mjs';
import { availabilityActiveIds, validateAvailability, validateAvailabilityLink } from './entity-list.mjs';

export const entityDetailCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'selection', 'fields', 'backLabel', 'availability'], at);
    text(block.heading, at + '.heading');
    id(block.selection, at + '.selection');
    if (Object.hasOwn(block, 'backLabel')) text(block.backLabel, at + '.backLabel');
    if (Object.hasOwn(block, 'fields')) {
      list(block.fields, at + '.fields');
      for (const field of block.fields) id(field, at + '.fields');
      if (new Set(block.fields).size !== block.fields.length) fail(at + ': duplicate detail field');
    }
    validateAvailability(block, at);
  },
  validateLinks(block, { entities, selections, workflows, at }) {
    const selection = selections.get(block.selection);
    if (!selection) fail(at + ': detail must bind a selection declared on this page');
    validateAvailabilityLink(block, selection.entity, workflows, at);
    const fields = new Set(allEntityFields(entities.get(selection.entity)).map(field => field.id));
    if (block.fields?.some(field => !fields.has(field))) fail(at + ': unknown detail field for selection entity');
  },
  render(block, context) {
    const { t, msg } = context.locale;
    const binding = context.pageState.read(block.selection);
    const heading = '<h2>' + esc(t(block.heading)) + '</h2>';
    if (!binding.record) return '<section class="entity-detail">' + heading +
      '<p class="empty-state">' + esc(msg(binding.id ? 'entity.notFound' : 'entity.selectForDetails')) + '</p></section>';
    const entity = context.entities.get(binding.entity);
    const available = allEntityFields(entity);
    const byId = new Map(available.map(field => [field.id, field]));
    const fields = block.fields?.map(field => byId.get(field)) ?? available;
    const values = computeEntityValues(entity, binding.record);
    const status = block.availability;
    const availability = status ?
      '<dt>' + esc(t(status.label)) + '</dt><dd>' + esc(t(availabilityActiveIds(status, context).has(binding.record.id) ? status.held : status.ready)) + '</dd>' : '';
    const backLabel = block.backLabel === 'Back to results' ? msg('entity.backToResults') :
      block.backLabel ? t(block.backLabel) : msg('entity.clearSelection');
    return '<section class="entity-detail">' + heading + '<a href="' +
      esc(context.pageState.href(block.selection, null)) + '">' + esc(backLabel) + '</a><dl>' +
      fields.map(field => '<dt>' + esc(t(field.label)) + '</dt><dd>' + entityDisplayValue(field, values[field.id], context) + '</dd>').join('') +
      availability + '</dl></section>';
  }
};
