import { isCalculated } from '../entity-calculation.mjs';
import { copyBatchLimit, createEntityOperations } from '../entity-operations.mjs';
import { recordLabel } from '../entities.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

const labels = ['fromLabel', 'toLabel', 'submitLabel'];
const relation = (entity, block) => entity.fields.find(field => field.id === block.groupBy);

export const entityCopyCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'description', 'entity', 'groupBy', 'copyFields', ...labels], at);
    for (const key of ['entity', 'groupBy']) id(block[key], at + '.' + key);
    for (const key of ['heading', ...labels]) text(block[key], at + '.' + key);
    if (Object.hasOwn(block, 'description')) text(block.description, at + '.description', 500);
    list(block.copyFields, at + '.copyFields');
    for (const key of block.copyFields) id(key, at + '.copyFields');
    if (new Set(block.copyFields).size !== block.copyFields.length) fail(at + ': copied fields must be distinct');
  },
  validateLinks(block, { entities, at }) {
    const entity = entities.get(block.entity);
    if (!entity) fail(at + ': copy must use a declared entity');
    const group = relation(entity, block);
    if (group?.type !== 'reference' || !group.required || group.target === entity.id) {
      fail(at + '.groupBy: choose a required reference to a different entity');
    }
    const fields = new Map(entity.fields.map(field => [field.id, field]));
    for (const key of block.copyFields) {
      const field = fields.get(key);
      if (!field || field.type === 'reference' || isCalculated(field)) {
        fail(at + '.copyFields: use stored scalar field IDs, not references or calculations');
      }
    }
    for (const field of entity.fields) {
      if (field.id !== group.id && field.required && !Object.hasOwn(field, 'default') &&
          !block.copyFields.includes(field.id)) fail(at + '.copyFields: include the required field ' + field.id);
    }
  },
  render(block, { appId, appPrefix = '', entities, readEntity, formIssue }) {
    const entity = entities.get(block.entity);
    const group = relation(entity, block);
    const parent = entities.get(group.target);
    const counts = new Map();
    for (const { values } of readEntity(entity.id)) {
      const key = values[group.id];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const parents = readEntity(parent.id);
    const sources = parents.filter(row => counts.has(row.id) && counts.get(row.id) <= copyBatchLimit);
    const targets = parents.filter(row => !counts.has(row.id));
    const select = (name, label, options, caption) => {
      const input = esc('field-' + block.id + '.' + name);
      return '<div><label for="' + input + '">' + esc(label) + '</label><select id="' + input + '" name="' + name +
        '" required><option value="">Choose a record</option>' + options.map(row => '<option value="' + esc(row.id) + '">' +
          esc(caption(row)) + '</option>').join('') + '</select></div>';
    };
    const label = row => recordLabel(row, parent);
    const description = block.description ? '<p>' + esc(block.description) + '</p>' : '';
    const form = !sources.length ? '<p class="empty-state">Choose a source group with 1 to ' + copyBatchLimit + ' active records.</p>' : !targets.length ?
      '<p class="empty-state">Add a new destination with no records before copying.</p>' :
      '<form class="entity-entry" method="post" action="' + esc(appPrefix + '/' + appId + '/' + block.id) + '">' +
      select('from', block.fromLabel, sources, row => label(row) + ' (' + counts.get(row.id) + ')') +
      select('to', block.toLabel, targets, label) + '<button type="submit">' + esc(block.submitLabel) + '</button></form>';
    const error = formIssue?.blockId === block.id ? '<p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' +
      esc(formIssue.error.message) + '</p>' : '';
    return '<section id="' + esc(block.id) + '"><h2>' + esc(block.heading) + '</h2>' + description + error + form + '</section>';
  },
  action(block, context) {
    if (context.segments.length) return { status: 404, message: 'Route not found.' };
    const from = context.data.getAll('from'), to = context.data.getAll('to');
    if (from.length !== 1 || to.length !== 1) return { status: 422, message: 'Choose one source and one destination.' };
    const result = createEntityOperations(context).copyRelated(block.entity, block.groupBy, from[0], to[0], block.copyFields);
    return result.status ? result : { focus: block.id };
  }
};
