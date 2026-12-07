import { currencyCodes, parseDecimalValue } from './data-semantics.mjs';
import { referenceInputLimit } from './form-limits.mjs';
import { fail, id, list, shape, text } from './validation.mjs';

const numberOps = new Map([
  ['gt', (a, b) => a > b], ['gte', (a, b) => a >= b],
  ['lt', (a, b) => a < b], ['lte', (a, b) => a <= b], ['eq', (a, b) => a === b]
]);
export const workflowComparisonLabels = Object.freeze({ gt: 'is greater than', gte: 'is at least',
  lt: 'is less than', lte: 'is at most', eq: 'equals' });
export const workflowReferenceLabels = Object.freeze({
  'reference-present': 'points to an existing record', 'reference-is': 'points to record' });
const referenceCondition = op => op === 'reference-present' || op === 'reference-is';
function finite(value) { return typeof value === 'number' && Number.isFinite(value); }

export function validateWorkflowRules(block, at, states) {
  const fields = new Set();
  if (Object.hasOwn(block, 'numberFields')) {
    list(block.numberFields, at + '.numberFields');
    for (const field of block.numberFields) {
      shape(field, ['id', 'label', 'required', 'currency'], at + '.numberField');
      id(field.id, at + '.numberField.id'); text(field.label, at + '.numberField.label');
      if (fields.has(field.id) || ['text','current','next'].includes(field.id)) fail(at + ': reserved or duplicate number field');
      if (Object.hasOwn(field, 'required') && typeof field.required !== 'boolean') fail(at + ': required must be true or false');
      if (Object.hasOwn(field, 'currency') && !currencyCodes.includes(field.currency)) {
        fail(at + ': currency must be USD, EUR or GBP');
      }
      fields.add(field.id);
    }
  }
  if (!Object.hasOwn(block, 'events')) return;
  shape(block.events, ['created', 'transitioned'], at + '.events');
  let count = 0;
  function checkCondition(condition, location) {
    if (condition?.op === 'state-is') {
      shape(condition, ['op', 'state'], location);
      if (!states.has(condition.state)) fail(location + ': unknown state');
    } else if (referenceCondition(condition?.op)) {
      const exact = condition.op === 'reference-is';
      shape(condition, exact ? ['op', 'field', 'value'] : ['op', 'field'], location);
      if (!Array.isArray(block.referenceFields) || !block.referenceFields.some(field => field?.id === condition.field)) {
        fail(location + ': condition requires a declared workflow reference field',
          { path: location + '.field', code: 'workflow-reference-field' });
      }
      if (exact) {
        text(condition.value, location + '.value', referenceInputLimit);
        if (condition.value !== condition.value.trim()) fail(location + '.value: record ID must not have surrounding whitespace');
      }
    } else {
      shape(condition, ['op', 'field', 'value'], location);
      const message = location + ': condition requires a declared number field and finite comparison';
      if (!numberOps.has(condition.op)) fail(message, { path: location + '.op', code: 'workflow-comparison' });
      if (!fields.has(condition.field)) fail(message, { path: location + '.field', code: 'workflow-number-field' });
      if (!finite(condition.value)) fail(message, { path: location + '.value' });
    }
  }
  function checkActions(actions, location, depth = 0) {
    if (depth > 5) fail(location + ': workflow rules exceed 5 nested levels');
    list(actions, location);
    for (const [i, action] of actions.entries()) {
      const a = location + '[' + i + ']';
      if (++count > 50) fail(a + ': workflow exceeds 50 rules');
      switch (action?.type) {
        case 'require':
          shape(action, ['type', 'when', 'message'], a);
          checkCondition(action.when, a + '.when'); text(action.message, a + '.message');
          break;
        case 'if':
          shape(action, ['type', 'when', 'then', 'else'], a);
          checkCondition(action.when, a + '.when');
          checkActions(action.then, a + '.then', depth + 1);
          if (Object.hasOwn(action, 'else')) checkActions(action.else, a + '.else', depth + 1);
          break;
        case 'set-state':
          if (block.access) fail(a + ': protected workflows do not support automatic state changes');
          shape(action, ['type', 'state'], a);
          if (!states.has(action.state)) fail(a + ': unknown rule state');
          break;
        default: fail(a + ': unregistered workflow rule');
      }
    }
  }
  for (const [event, actions] of Object.entries(block.events)) checkActions(actions, at + '.events.' + event);
}

export function readWorkflowNumbers(block, data) {
  const entries = [];
  for (const field of block.numberFields ?? []) {
    const raw = data.get(field.id)?.trim();
    if (!raw) {
      if (field.required) return { field: field.id, error: field.label + ' is required.',
        messageId: 'validation.fieldRequired', messageParams: { field: field.label } };
      continue;
    }
    const parsed = parseDecimalValue(raw, { currency: field.currency, label: field.label });
    if (parsed.error) {
      return { field: field.id, error: parsed.error, messageId: parsed.messageId, messageParams: parsed.messageParams };
    }
    entries.push([field.id, parsed.value]);
  }
  return { values: Object.fromEntries(entries) };
}

export function runWorkflowEvent(block, event, source, trace, readEntity) {
  const record = { ...source };
  function matches(condition) {
    if (condition.op === 'state-is') return record.state === condition.state;
    const value = record.values?.[condition.field];
    if (referenceCondition(condition.op)) {
      if (typeof value !== 'string' || !value || (condition.op === 'reference-is' && value !== condition.value)) return false;
      const target = block.referenceFields.find(field => field.id === condition.field).target;
      return readEntity?.(target).some(row => row.id === value) ?? false;
    }
    return finite(value) && numberOps.get(condition.op)(value, condition.value);
  }
  function run(actions, path) {
    for (const [index, action] of (actions ?? []).entries()) {
      const location = trace ? path + '[' + index + ']' : '';
      if (action.type === 'require' || action.type === 'if') {
        const matched = matches(action.when);
        if (trace && trace.length < 20) {
          const field = action.when.field;
          trace.push({ location: location + '.when', kind: action.type, field,
            value: field ? record.values?.[field] : record.state, comparison: action.when.op,
            operand: field ? action.when.value : action.when.state, matched });
        }
        if (action.type === 'require' && !matched) {
          return { status: 422, message: action.message, field: action.when.field };
        }
        if (action.type === 'if') {
          const next = matched ? 'then' : 'else';
          const error = run(action[next], trace ? location + '.' + next : '');
          if (error) return error;
        }
      }
      if (action.type === 'set-state' && action.state !== record.state) {
        if (block.durable?.approvalStates?.includes(record.state)) {
          return { status: 409, messageId: 'validation.ruleBypassApproval', message: 'A workflow rule cannot bypass a human approval state.' };
        }
        if (block.decisionActions?.some(decision => decision.from === record.state && decision.to === action.state)) {
          return { status: 409, messageId: 'validation.ruleNamedDecision', message: 'A workflow rule cannot perform a named decision.' };
        }
        if (event === 'transitioned' && !block.states.find(state => state.id === record.state)?.next?.includes(action.state)) {
          return { status: 409, messageId: 'validation.ruleDisallowedTransition', message: 'A workflow rule requested a disallowed state transition.' };
        }
        if (trace && trace.length < 20) trace.push({ location: location + '.state', kind: 'set-state', state: action.state });
        record.state = action.state;
      }
    }
  }
  const error = run(block.events?.[event], 'events.' + event);
  return error ? { error } : { record };
}
