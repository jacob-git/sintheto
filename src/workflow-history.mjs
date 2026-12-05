import { fail, id, list, shape, text } from './validation.mjs';

export const reasonLimit = 300;
const historyLimit = 50;

export function validateDecisionActions(block, at) {
  if (!Object.hasOwn(block, 'decisionActions')) return;
  const where = at + '.decisionActions';
  list(block.decisionActions, where);
  const ids = new Set();
  const edges = new Set();
  for (const action of block.decisionActions) {
    shape(action, ['id', 'label', 'from', 'to', 'reasonLabel'], where);
    id(action.id, where + '.id');
    text(action.label, where + '.label');
    if (Object.hasOwn(action, 'reasonLabel')) text(action.reasonLabel, where + '.reasonLabel');
    if (!block.states.find(state => state.id === action.from)?.next?.includes(action.to)) {
      fail(where + ': each action must name a declared transition');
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

export function rememberWorkflowStep(block, record, { kind, at, from, action, actor, reason }) {
  if (!block.decisionActions) return;
  const previous = record.history ?? [];
  if (previous.length >= historyLimit) record.historyTruncated = true;
  record.history = [...previous.slice(1 - historyLimit), {
    kind, at: new Date(at).toISOString(), to: record.state,
    ...(from ? { from } : {}),
    ...(action ? { action: action.id, label: action.label } : {}),
    ...(actor ? { actorId: actor.id } : {}),
    ...(reason ? { reason } : {})
  }];
}
