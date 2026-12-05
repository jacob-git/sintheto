import { canReview, canSubmit, hasRole, validateWorkflowAccess } from '../access.mjs';
import { pagePath } from '../application.mjs';
import { randomUUID } from 'node:crypto';
import { recordLabel } from '../entities.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { checkExclusiveActive, readWorkflowReferences, readWorkflowTextFields, validateWorkflowReferences, validateWorkflowTextFields, workflowFields, workflowValue } from '../workflow-fields.mjs';
import { readWorkflowNumbers, runWorkflowEvent, validateWorkflowRules } from '../workflow-rules.mjs';

import { enterDurableState, isApprovalState, tickDurableRecord, validateDurable } from '../workflow-durable.mjs';

function describeRun(block, record, { t, date }) {
  if (!record.run) return '';
  const pieces = [];
  if (isApprovalState(block, record.state)) pieces.push(t('Awaiting human confirmation'));
  const timer = record.run.timer;
  if (timer) pieces.push(timer.status === 'waiting'
    ? t('Timer due') + ' ' + date(timer.dueAt)
    : t('Timer blocked'));
  for (const job of record.run.jobs) {
    if (job.status === 'completed') pieces.push(t('Receipt written'));
    else if (job.status === 'failed') pieces.push('Receipt failed after ' + job.attempts + ' attempts');
    else if (job.attempts) pieces.push('Receipt retry pending (attempts: ' + job.attempts + ')');
    else pieces.push(t('Receipt pending'));
  }
  return pieces.length ? '<p class="workflow-run">' + esc(t('Run')) + ': ' + esc(pieces.join(' · ')) + '</p>' : '';
}

const pageKey = block => block.id + '.page';
const requestedPage = (block, query) => {
  const raw = query?.get(pageKey(block));
  return /^\d{1,6}$/.test(raw ?? '') && Number(raw) > 0 ? Number(raw) : 1;
};
export function workflowReturnQuery(block, query, isTransition) {
  if (!block.pageSize || !isTransition) return '';
  const page = requestedPage(block, query);
  return page > 1 ? '?' + new URLSearchParams({ [pageKey(block)]: String(page) }) : '';
}

function pageRecords(block, records, { appId, pageId, query, locale }) {
  if (!block.pageSize) return { rows: records, controls: '', actionQuery: '' };
  const { t, number } = locale;
  const last = Math.max(1, Math.ceil(records.length / block.pageSize));
  const active = Math.min(requestedPage(block, query), last);
  const end = records.length - (active - 1) * block.pageSize;
  const rows = records.slice(Math.max(0, end - block.pageSize), end).reverse();
  const link = (page, label) => {
    const next = new URLSearchParams(query);
    if (page === 1) next.delete(pageKey(block));
    else next.set(pageKey(block), String(page));
    return '<a href="' + esc(pagePath(appId, pageId) + (next.size ? '?' + next : '')) + '">' + esc(t(label)) + '</a>';
  };
  const controls = last === 1 ? '' : '<nav class="workflow-pagination" aria-label="' +
    esc(t(block.heading) + ' · ' + t('Pages')) + '">' +
    (active > 1 ? link(active - 1, 'Previous') : '') +
    '<span>' + esc(t('Page') + ' ' + number(active) + ' ' + t('of') + ' ' + number(last)) + '</span>' +
    (active < last ? link(active + 1, 'Next') : '') + '</nav>';
  return { rows, controls, actionQuery: active > 1 ? '?' + new URLSearchParams({ [pageKey(block)]: String(active) }) : '' };
}

export const workflowCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'fieldLabel', 'initial', 'states', 'numberFields', 'textFields', 'referenceFields', 'exclusiveActive', 'events', 'durable', 'access', 'pageSize'], at);
    text(block.heading, at + '.heading');
    if (Object.hasOwn(block, 'pageSize') && (!Number.isInteger(block.pageSize) || block.pageSize < 1 || block.pageSize > 100)) {
      fail(at + ': pageSize must be an integer from 1 to 100');
    }
    text(block.fieldLabel, at + '.fieldLabel'); list(block.states, at + '.states');
    const states = new Set();
    for (const state of block.states) {
      shape(state, ['id', 'label', 'next'], at + '.state');
      id(state.id, at + '.state.id'); text(state.label, at + '.state.label');
      if (states.has(state.id)) fail(at + ': duplicate state id');
      states.add(state.id);
      if (Object.hasOwn(state, 'next') && !Array.isArray(state.next)) fail(at + ': next must be a list');
    }
    if (!states.has(block.initial)) fail(at + ': initial state does not exist');
    for (const state of block.states) {
      if (new Set(state.next).size !== (state.next?.length ?? 0)) fail(at + ': duplicate transition');
      for (const next of state.next ?? []) if (!states.has(next)) fail(at + ': unknown target state');
    }
    validateWorkflowRules(block, at, states);
    validateWorkflowTextFields(block, at);
    validateDurable(block, at);
    validateWorkflowAccess(block, at);
    validateWorkflowReferences(block, at, states);
  },
  validateLinks(block, { entities, at }) {
    for (const field of block.referenceFields ?? []) {
      if (!entities.has(field.target)) fail(at + ': workflow reference target must be a declared entity');
    }
  },
  render(block, context) {
    const { appId, readRecords, locale, entities, readEntity, actor } = context;
    const { t } = locale;
    const route = '/' + appId + '/' + block.id;
    const numericInputs = (block.numberFields ?? []).map(field =>
      '<label>' + esc(t(field.label)) + ' <input name="' + field.id + '" type="number" step="any"' +
      (field.required ? ' required' : '') + '></label>'
    ).join('');
    const textInputs = (block.textFields ?? []).map(field => {
      const required = field.required ? ' required' : '';
      const name = ' name="' + esc(field.id) + '"';
      const input = field.choices ? '<select' + name + required + '><option value="">' + esc(t('Select an option')) +
        '</option>' + field.choices.map(value => '<option value="' + esc(value) + '">' + esc(t(value)) + '</option>').join('') + '</select>' :
        '<input' + name + required + ' maxlength="100">';
      return '<label>' + esc(t(field.label)) + ' ' + input + '</label>';
    }).join('');
    const referenceInputs = (block.referenceFields ?? []).map(field => {
      const target = entities.get(field.target);
      const options = readEntity(field.target).map(row => '<option value="' + esc(row.id) + '">' +
        esc(recordLabel(row, target)) + '</option>').join('');
      return '<label>' + esc(t(field.label)) + ' <select name="' + esc(field.id) + '"' +
        (field.required ? ' required' : '') + '><option value="">' + esc(t('Select a record')) + '</option>' +
        options + '</select></label>';
    }).join('');
    const result = pageRecords(block, readRecords(block.id), context);
    const rows = result.rows.map(record => {
      const current = block.states.find(state => state.id === record.state);
      const timed = record.run?.timer?.status === 'waiting' ? record.run.timer.next : null;
      const actions = (canReview(block, actor, record) ? current?.next ?? [] : []).filter(next => next !== timed).map(next => {
        const label = block.states.find(state => state.id === next).label;
        return '<button name="next" value="' + esc(next) + '">' + esc(t(label)) + '</button>';
      }).join('');
      const values = workflowFields(block).filter(field => record.values?.[field.id] !== undefined)
        .map(field => '<div><dt>' + esc(t(field.label)) + '</dt><dd>' + esc(workflowValue(field, record.values[field.id], context)) + '</dd></div>').join('');
      return '<li><div class="workflow-record-heading"><strong>' + esc(record.text) + '</strong><span class="record-state">' +
        esc(current ? t(current.label) : record.state) + '</span></div>' +
        (values ? '<dl class="workflow-values">' + values + '</dl>' : '') + describeRun(block, record, locale) +
        (actions ? '<form method="post" action="' + route + '/' + esc(record.id) + esc(result.actionQuery) + '"><input type="hidden" name="current" value="' +
          esc(record.state) + '">' + (isApprovalState(block, record.state)
            ? '<label><input type="checkbox" name="approved" value="yes" required> ' + esc(t('Confirm approval decision')) + '</label>' : '') +
          actions + '</form>' : '') + '</li>';
    }).join('');
    const intake = canSubmit(block, actor) ? '<form class="workflow-entry" method="post" action="' + route + '">' +
      '<div class="workflow-primary"><label for="field-' + block.id + '">' + esc(t(block.fieldLabel)) + '</label> <input id="field-' + block.id +
      '" name="text" required maxlength="200"></div>' + referenceInputs + textInputs + numericInputs + ' <button type="submit">' +
      esc(t('Submit')) + '</button></form>' : '<p>Review-only view. This account cannot submit requests.</p>';
    return '<section><h2>' + esc(t(block.heading)) + '</h2>' + intake +
      (rows ? '<ul class="workflow-rows">' + rows + '</ul>' : '<p class="empty-state">' + esc(t('No records yet.')) + '</p>') + result.controls + '</section>';
  },
  action(block, { segments, data, readRecords, saveRecords, readEntity, actor, now = Date.now }) {
    // From read through save there is no await: one server process serializes these mutations.
    if (segments.length > 1) return { status: 404, message: 'Route not found.' };
    const [recordId] = segments;
    if (!recordId && !canSubmit(block, actor)) return { status: 403, message: 'This account cannot submit requests.' };
    if (recordId && block.access && !hasRole(actor, block.access.reviewRoles)) return { status: 403, message: 'This account cannot review requests.' };
    const rows = readRecords();
    if (!recordId) {
      const value = data.get('text')?.trim();
      if (!value || value.length > 200) return { status: 422, message: 'Enter 1 to 200 characters.' };
      if (rows.length >= 1000) return { status: 409, message: 'This local demo supports 1,000 records per workflow.' };
      const numeric = readWorkflowNumbers(block, data);
      if (numeric.error) return { status: 422, message: numeric.error };
      const newRow = { id: randomUUID(), text: value, state: block.initial, ...(block.access ? { createdBy: actor.id } : {}) };
      const strings = readWorkflowTextFields(block, data);
      if (strings.error) return { status: 422, message: strings.error };
      const refs = readWorkflowReferences(block, data, readEntity);
      if (refs.error) return { status: 422, message: refs.error };
      const values = { ...strings.values, ...numeric.values, ...refs.values };
      if (Object.keys(values).length) newRow.values = values;
      const result = runWorkflowEvent(block, 'created', newRow);
      if (result.error) return result.error;
      const conflict = checkExclusiveActive(block, result.record, rows);
      if (conflict) return conflict;
      const entered = enterDurableState(block, result.record, undefined, now());
      if (entered.error) return entered.error;
      rows.push(entered.record);
    } else {
      const row = rows.find(record => record.id === recordId);
      if (!row) return { status: 404, message: 'Record not found.' };
      if (block.access && !canReview(block, actor, row)) return { status: 403, message: 'A reviewer must be authorized and cannot review their own request.' };
      const current = block.states.find(state => state.id === row.state);
      const next = data.get('next');
      if (data.get('current') !== row.state || !current?.next?.includes(next)) {
        return { status: 409, message: 'This transition is no longer available. Reload the app.' };
      }
      if (row.run?.timer?.status === 'waiting' && row.run.timer.next === next) {
        return { status: 409, message: 'This transition is scheduled by the timer.' };
      }
      if (isApprovalState(block, row.state) && data.get('approved') !== 'yes') {
        return { status: 422, message: 'Confirm the approval decision first.' };
      }
      const result = runWorkflowEvent(block, 'transitioned', { ...row, state: next });
      if (result.error) return result.error;
      const conflict = checkExclusiveActive(block, result.record, rows);
      if (conflict) return conflict;
      const entered = enterDurableState(block, result.record, row.state, now());
      if (entered.error) return entered.error;
      Object.assign(row, entered.record);
      if (block.access) {
        row.lastDecision = { actorId: actor.id, at: new Date(now()).toISOString(), from: current.id, to: row.state };
      }
    }
    saveRecords(rows);
  },
  tick(block, { now, readRecords, saveRecords, writeReceipt }) {
    if (!block.durable) return;
    const rows = readRecords();
    const advanced = rows.map(row => tickDurableRecord(block, row, now, writeReceipt));
    if (advanced.some((row, index) => row !== rows[index])) saveRecords(advanced);
  }
};
