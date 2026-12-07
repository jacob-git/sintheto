import { hasRole } from './access.mjs';
import { fail, id, shape, text } from './validation.mjs';

export function validateAvailability(config, at) {
  shape(config, ['source', 'label', 'ready', 'held', 'enabledField', 'disabled'], at);
  id(config.source, at + '.source');
  for (const key of ['label', 'ready', 'held']) text(config[key], at + '.' + key);
  const enabled = Object.hasOwn(config, 'enabledField');
  if (enabled !== Object.hasOwn(config, 'disabled')) fail(at + ': pair enabledField with a disabled label');
  if (enabled) {
    id(config.enabledField, at + '.enabledField');
    text(config.disabled, at + '.disabled');
  }
}

export function validateAvailabilitySource(config, entity, workflows, at) {
  const workflow = workflows.get(config.source);
  const ref = workflow?.referenceFields?.find(field => field.id === workflow.exclusiveActive?.field);
  if (ref?.target !== entity.id) fail(at + ': availability requires a workflow with exclusiveActive for the same entity');
  if (config.enabledField && entity.fields.find(field => field.id === config.enabledField)?.type !== 'boolean') {
    fail(at + ': enabledField must be a declared boolean field');
  }
}

export function entityAvailability(config, entity, context) {
  const workflow = context.workflowDefinition(config.source);
  // A reporter's filtered view cannot prove that an asset has no open repair.
  if (workflow.access && !hasRole(context.actor, workflow.access.reviewRoles)) {
    return { keys: [], label: () => 'Not available to this role' };
  }
  const policy = workflow.exclusiveActive;
  const active = new Set();
  for (const record of context.readRecords(config.source)) {
    if (policy.states.includes(record.state)) active.add(record.values?.[policy.field]);
  }
  const field = config.enabledField && entity.fields.find(field => field.id === config.enabledField);
  function state(row) {
    if (active.has(row.id)) return 'held';
    if (field && (Object.hasOwn(row.values, field.id) ? row.values[field.id] : field.default) !== true) return 'disabled';
    return 'ready';
  }
  return { keys: field ? ['ready', 'held', 'disabled'] : ['ready', 'held'], state, label: row => config[state(row)] };
}
