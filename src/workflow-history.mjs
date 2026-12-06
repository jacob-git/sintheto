import { fail, id, list, shape, text } from './validation.mjs';

export { decisionReasonLimit as reasonLimit } from './form-limits.mjs';
const historyLimit = 50;

export function validateDecisionActions(block, at) {
  if (!Object.hasOwn(block, 'decisionActions')) return;
  const where = at + '.decisionActions';
  list(block.decisionActions, where);
  const ids = new Set();
  const edges = new Set();
  for (const [index, action] of block.decisionActions.entries()) {
    const path = where + '[' + index + ']';
    shape(action, ['id', 'label', 'from', 'to', 'reasonLabel'], path);
    id(action.id, path + '.id');
    text(action.label, path + '.label');
    if (Object.hasOwn(action, 'reasonLabel')) text(action.reasonLabel, path + '.reasonLabel');
    if (!block.states.find(state => state.id === action.from)?.next?.includes(action.to)) {
      fail(where + ': each action must name a declared transition', { path, code: 'decision-transition' });
    }
    if (block.durable?.timers?.some(timer => timer.state === action.from && timer.next === action.to)) {
      fail(where + ': a decision action cannot replace a scheduled transition');
    }
    const edge = action.from + ':' + action.to;
    if (ids.has(action.id) || edges.has(edge)) fail(where + ': duplicate action ID or transition');
    ids.add(action.id);
    edges.add(edge);
  }
}

export function rememberWorkflowStep(block, record, { kind, at, from, action, actor, reason, assignment }) {
  if (!block.decisionActions && !block.assignment) return;
  const previous = record.history ?? [];
  if (previous.length >= historyLimit) record.historyTruncated = true;
  record.history = [...previous.slice(1 - historyLimit), {
    kind, at: new Date(at).toISOString(), to: record.state,
    ...(from ? { from } : {}),
    ...(action ? { action: action.id, label: action.label } : {}),
    ...(actor ? { actorId: actor.id } : {}),
    ...(reason ? { reason } : {}),
    ...(assignment ? { assignment } : {})
  }];
}
