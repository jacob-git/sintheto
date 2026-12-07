import { esc } from '../render.mjs';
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
    const fields = new Set(entities.get(selection.entity).fields.map(field => field.id));
    if (block.fields?.some(field => !fields.has(field))) fail(at + ': unknown detail field for selection entity');
  },
  render(block, context) {
    const binding = context.pageState.read(block.selection);
    const heading = '<h2>' + esc(block.heading) + '</h2>';
    if (!binding.record) return '<section class="entity-detail">' + heading +
      '<p class="empty-state">' + (binding.id ? 'That record was not found.' : 'Select a record to see its details.') + '</p></section>';
    const entity = context.entities.get(binding.entity);
    const byId = new Map(entity.fields.map(field => [field.id, field]));
    const fields = block.fields?.map(field => byId.get(field)) ?? entity.fields;
    const status = block.availability;
    const availability = status ?
      '<dt>' + esc(status.label) + '</dt><dd>' + esc(availabilityActiveIds(status, context).has(binding.record.id) ? status.held : status.ready) + '</dd>' : '';
    return '<section class="entity-detail">' + heading + '<a href="' +
      esc(context.pageState.href(block.selection, null)) + '">' + esc(block.backLabel ?? 'Clear selection') + '</a><dl>' +
      fields.map(field => '<dt>' + esc(field.label) + '</dt><dd>' + entityDisplayValue(field, binding.record.values[field.id], context) + '</dd>').join('') +
      availability + '</dl></section>';
  }
};
