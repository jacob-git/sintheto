import { esc } from './render.mjs';
import { fail, list, shape } from './validation.mjs';

const hour = 60 * 60 * 1000;
export const maxDeadlineHours = 365 * 24;
export const validDeadline = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

export function validateDeadline(block, at, states) {
  if (!Object.hasOwn(block, 'deadline')) return;
  const value = block.deadline;
  const where = at + '.deadline';
  shape(value, ['hours', 'activeStates', 'escalationHours'], where);
  for (const key of ['hours', 'escalationHours']) {
    if (key === 'escalationHours' && !Object.hasOwn(value, key)) continue;
    if (!Number.isInteger(value[key]) || value[key] < 1 || value[key] > maxDeadlineHours) {
      fail(where + '.' + key + ': use whole hours from 1 to ' + maxDeadlineHours);
    }
  }
  list(value.activeStates, where + '.activeStates');
  if (value.activeStates.some(state => !states.has(state)) || new Set(value.activeStates).size !== value.activeStates.length) {
    fail(where + ': activeStates must be distinct declared states');
  }
}

export const initialDeadline = (block, at) => at + block.deadline.hours * hour;

export function deadlineStatus(block, record, at) {
  if (!block.deadline || !validDeadline(record.dueAt) || !block.deadline.activeStates.includes(record.state)) return '';
  const lateBy = at - record.dueAt;
  if (block.deadline.escalationHours && lateBy >= block.deadline.escalationHours * hour) return 'escalation';
  return lateBy >= 0 ? 'overdue' : 'on-track';
}

export function deadlineMatches(block, record, at, filter) {
  if (!filter) return true;
  const status = deadlineStatus(block, record, at);
  return status === filter || filter === 'overdue' && status === 'escalation';
}

function formatDuration(ms) {
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return mins + 'm';
  if (mins < 24 * 60) return Math.round(mins / 60) + 'h';
  const days = Math.floor(mins / 1440);
  const hrs = Math.round((mins % 1440) / 60);
  return hrs > 0 && hrs < 24 ? days + 'd ' + hrs + 'h' : (hrs >= 24 ? (days + 1) + 'd' : days + 'd');
}

export function deadlineMarkup(block, record, { locale: { msg, dateLabel }, renderedAt = Date.now() }) {
  if (!block?.deadline) return '';
  if (!validDeadline(record.dueAt)) return esc(msg('workflow.noDeadlineRecorded'));
  const status = deadlineStatus(block, record, renderedAt);
  const date = '<time datetime="' + new Date(record.dueAt).toISOString() + '">' + esc(dateLabel(record.dueAt)) + '</time>';
  const label = ({ overdue: 'workflow.overdue', escalation: 'workflow.needsEscalation' })[status];
  const tone = status === 'escalation' ? 'danger' : 'warning';
  if (label) {
    const rel = formatDuration(renderedAt - record.dueAt);
    return '<strong data-tone="' + tone + '" class="workflow-deadline-tag">' + esc(msg(label)) +
      '</strong> <span class="workflow-deadline-rel">' + esc(msg('workflow.overdueBy', { duration: rel })) +
      '</span> <span class="workflow-deadline-exact">(' + date + ')</span>';
  }
  if (status === 'on-track') {
    const rel = formatDuration(record.dueAt - renderedAt);
    return '<span class="workflow-deadline-rel">' + esc(msg('workflow.dueIn', { duration: rel })) +
      '</span> <span class="workflow-deadline-exact">(' + date + ')</span>';
  }
  return date;
}
