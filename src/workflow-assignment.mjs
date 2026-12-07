import { recordLabel } from './entities.mjs';
import { referenceInputLimit } from './form-limits.mjs';
import { fail, list, shape } from './validation.mjs';

export const assigneeInput = '_sintheto_assignee';

export function validateAssignment(block, at, states) {
  if (!Object.hasOwn(block, 'assignment')) return;
  const where = at + '.assignment';
  const value = block.assignment;
  shape(value, ['field', 'states'], where);
  const field = assignmentField(block);
  if (!field || field.required) fail(where + ': assignment requires an optional workflow reference field');
  list(value.states, where + '.states');
  if (value.states.some(state => !states.has(state)) || new Set(value.states).size !== value.states.length) {
    fail(where + ': assignment states must be distinct declared workflow states');
  }
}

export const assignmentField = block => block.assignment &&
  block.referenceFields?.find(field => field.id === block.assignment.field);

export const canChangeAssignment = (block, state) => block.assignment?.states.includes(state) ?? false;

export function prepareAssignment(block, record, data, { entities, readEntity }) {
  if (!canChangeAssignment(block, record.state)) {
    return { error: { status: 409, messageId: 'validation.assignmentUnavailable', message: 'Assignment is not available in this status.' } };
  }
  const field = assignmentField(block);
  const ids = data.getAll(assigneeInput);
  if (ids.length !== 1 || !ids[0] || ids[0].length > referenceInputLimit) {
    return { error: { status: 422, messageId: 'validation.existingAssignee', message: 'Choose an existing assignee.' } };
  }
  const rows = readEntity(field.target);
  const target = rows.find(row => row.id === ids[0]);
  if (!target) return { error: { status: 422, messageId: 'validation.existingAssignee', message: 'Choose an existing assignee.' } };
  const beforeId = record.values?.[field.id];
  if (beforeId === target.id) return {};
  const previous = rows.find(row => row.id === beforeId);
  const entity = entities.get(field.target);
  return {
    values: { ...record.values, [field.id]: target.id },
    assignment: {
      toId: target.id, toLabel: recordLabel(target, entity),
      ...(beforeId ? { fromId: beforeId, ...(previous ? { fromLabel: recordLabel(previous, entity) } : {}) } : {})
    }
  };
}
