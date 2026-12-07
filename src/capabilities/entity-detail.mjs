import { entityAvailability, validateAvailability, validateAvailabilitySource } from '../entity-availability.mjs';
import { projectEntityValues } from '../entity-calculation.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { entityDisplayValue } from './entity-form.mjs';

export const entityDetailCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'selection', 'fields', 'backLabel', 'availability'], at);
    text(block.heading, at + '.heading');
    id(block.selection, at + '.selection');
    if (Object.hasOwn(block, 'backLabel')) text(block.backLabel, at + '.backLabel');
    if (Object.hasOwn(block, 'availability')) validateAvailability(block.availability, at + '.availability');
    if (Object.hasOwn(block, 'fields')) {
      list(block.fields, at + '.fields');
      for (const field of block.fields) id(field, at + '.fields');
      if (new Set(block.fields).size !== block.fields.length) fail(at + ': duplicate detail field');
    }
  },
  validateLinks(block, { entities, selections, workflows, at }) {
    const selection = selections.get(block.selection);
    if (!selection) fail(at + ': detail must bind a selection declared on this page');
    const entity = entities.get(selection.entity);
    const fields = new Set(entity.fields.map(field => field.id));
    if (block.fields?.some(field => !fields.has(field))) fail(at + ': unknown detail field for selection entity');
    if (block.availability) validateAvailabilitySource(block.availability, entity, workflows, at + '.availability');
  },
  render(block, context) {
    const binding = context.pageState.read(block.selection);
    const heading = '<h2>' + esc(block.heading) + '</h2>';
    if (!binding.record) return '<section class="entity-detail">' + heading +
      '<p class="empty-state">' + (binding.id ? 'That record was not found.' : 'Select a record to see its details.') + '</p></section>';
    const entity = context.entities.get(binding.entity);
    const values = projectEntityValues(entity)(binding.record.values);
    const byId = new Map(entity.fields.map(field => [field.id, field]));
    const fields = block.fields?.map(field => byId.get(field)) ?? entity.fields;
    const status = block.availability;
    const availability = status ? '<dt>' + esc(status.label) + '</dt><dd>' +
      esc(entityAvailability(status, entity, context).label(binding.record)) + '</dd>' : '';
    return '<section class="entity-detail">' + heading + '<a href="' +
      esc(context.pageState.href(block.selection, null)) + '">' + esc(block.backLabel ?? 'Clear selection') + '</a><dl>' +
      fields.map(field => '<dt>' + esc(field.label) + '</dt><dd>' + entityDisplayValue(field, values[field.id], context) + '</dd>').join('') +
      availability + '</dl></section>';
  }
};
