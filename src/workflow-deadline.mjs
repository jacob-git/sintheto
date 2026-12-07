import { localDeadline, validScheduleTime, validScheduleZone } from './local-schedule.mjs';
import { esc } from './render.mjs';
import { fail, list, shape } from './validation.mjs';

const hour = 60 * 60 * 1000;
export const maxDeadlineHours = 365 * 24;
export const validDeadline = value => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15;

export function validateDeadline(block, at, states) {
  if (!Object.hasOwn(block, 'deadline')) return;
  const value = block.deadline;
  const where = at + '.deadline';
  shape(value, ['hours', 'local', 'activeStates', 'escalationHours'], where);
  const local = Object.hasOwn(value, 'local');
  if (local === Object.hasOwn(value, 'hours')) fail(where + ': declare exactly one of hours or local');
  if (local) {
    const schedule = value.local;
    const path = where + '.local';
    shape(schedule, ['days', 'time', 'timeZone', 'repeatedTime'], path);
    if (!Number.isInteger(schedule.days) || schedule.days < 1 || schedule.days > 365) {
      fail(path + '.days: use whole calendar days from 1 to 365');
    }
    if (!validScheduleTime(schedule.time)) fail(path + '.time: use 24-hour HH:mm');
    if (!validScheduleZone(schedule.timeZone)) fail(path + '.timeZone: use a named time zone such as America/Chicago or UTC');
    if (Object.hasOwn(schedule, 'repeatedTime') && !['reject', 'earlier', 'later'].includes(schedule.repeatedTime)) {
      fail(path + '.repeatedTime: use reject, earlier or later');
    }
  }
  for (const key of ['hours', 'escalationHours']) {
    if (!Object.hasOwn(value, key)) continue;
    if (!Number.isInteger(value[key]) || value[key] < 1 || value[key] > maxDeadlineHours) {
      fail(where + '.' + key + ': use whole hours from 1 to ' + maxDeadlineHours);
    }
  }
  list(value.activeStates, where + '.activeStates');
  if (value.activeStates.some(state => !states.has(state)) || new Set(value.activeStates).size !== value.activeStates.length) {
    fail(where + ': activeStates must be distinct declared states');
  }
}

export const initialDeadline = (block, at) => block.deadline.local
  ? localDeadline(at, block.deadline.local)
  : { dueAt: at + block.deadline.hours * hour };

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

export function deadlineMarkup(block, record, { locale: { t, dateLabel }, renderedAt = Date.now() }) {
  if (!block?.deadline) return '';
  if (!validDeadline(record.dueAt)) return esc(t('No deadline recorded', 'workflow.noDeadline'));
  const status = deadlineStatus(block, record, renderedAt);
  const date = '<time datetime="' + new Date(record.dueAt).toISOString() + '">' + esc(dateLabel(record.dueAt)) + '</time>';
  const label = ({ overdue: 'Overdue', escalation: 'Needs escalation' })[status];
  return label ? '<strong class="workflow-deadline-tag">' + esc(t(label, label === 'Overdue' ? 'workflow.overdue' : 'workflow.needsEscalation')) + '</strong> · ' + date : date;
}
