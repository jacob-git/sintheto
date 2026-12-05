import { randomUUID } from 'node:crypto';
import { readEntityForm } from '../entities.mjs';
import { esc } from '../render.mjs';
import { fail, id, shape, text } from '../validation.mjs';

function recordLabel(row, entity) {
  const label = entity.fields.find(field => field.type === 'text' && row.values[field.id]);
  return label ? row.values[label.id] : row.id;
}
function control(field, { entities, readEntity }) {
  const shared = ' name="' + field.id + '"';
  const required = field.required && !Object.hasOwn(field, 'default') ? ' required' : '';
  if (field.type === 'reference') {
    const target = entities.get(field.target);
    return '<select' + shared + required + '><option value="">Select a record</option>' +
      readEntity(field.target).map(row => '<option value="' + esc(row.id) + '">' +
        esc(recordLabel(row, target)) + '</option>').join('') + '</select>';
  }
  if (field.type === 'boolean') {
    const defaultOption = Object.hasOwn(field, 'default') ? 'Use default' : 'Select a value';
    return '<select' + shared + required + '><option value="">' + defaultOption +
      '</option><option value="true">Yes</option><option value="false">No</option></select>';
  }
  const inputType = field.type === 'number' ? 'number' : 'text';
  const inputRules = field.type === 'number' ? ' step="any"' : ' maxlength="500"';
  const placeholder = Object.hasOwn(field, 'default') ? ' placeholder="' + esc(field.default) + '"' : '';
  return '<input type="' + inputType + '"' + shared + required + inputRules + placeholder + '>';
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
    const { appId, entities } = context;
    const cached = new Map();
    const readEntity = entityId => {
      if (!cached.has(entityId)) cached.set(entityId, context.readEntity(entityId));
      return cached.get(entityId);
    };
    const entity = entities.get(block.entity);
    const input = entity.fields.map(field => '<label>' + esc(field.label) + ' ' + control(field, { entities, readEntity }) + '</label>').join('');
    const rows = readEntity(entity.id).map(row => {
      const cells = entity.fields.map(field => {
        const value = row.values[field.id];
        if (value === undefined) return '';
        const target = field.type === 'reference' ? entities.get(field.target) : null;
        if (!target) return esc(value);
        const related = readEntity(field.target).find(parent => parent.id === value);
        return related ? esc(recordLabel(related, target)) : 'Unavailable record';
      });
      return '<li>' + cells.filter(Boolean).join(' · ') + '</li>';
    }).join('');
    return '<section><h2>' + esc(block.heading) + '</h2><form method="post" action="/' + appId + '/' +
      block.id + '">' + input + '<button type="submit">Create record</button></form>' +
      (rows ? '<ul>' + rows + '</ul>' : '<p>No records yet.</p>') + '</section>';
  },
  action(block, { segments, data, entities, readEntity, saveEntity }) {
    if (segments.length) return { status: 404, message: 'Route not found.' };
    const result = readEntityForm(entities.get(block.entity), data, readEntity);
    if (result.error) return { status: 422, message: result.error };
    const rows = readEntity(block.entity);
    if (rows.length >= 1000) return { status: 409, message: 'This local demo supports 1,000 records per entity.' };
    rows.push({ id: randomUUID(), values: result.values });
    saveEntity(block.entity, rows);
  }
};
