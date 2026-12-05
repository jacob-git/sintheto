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

const focusControl = '<input type="hidden" name="_sintheto_focus" value="record">';
const recordAnchor = (block, recordId) => 'workflow-' + block.id + '.' + recordId;
const invalidControl = errorId => ' aria-invalid="true" aria-describedby="' + esc(errorId) + '" autofocus';
const fieldMessage = (id, message) => '<span class="workflow-field-error" id="' + esc(id) + '">' + esc(message) + '</span>';
const formMessage = message => '<p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' + esc(message) + '</p>';

function renderIntake(block, route, { locale: { t }, entities, readEntity }, issue) {
  const field = ({ id, label, required }, input) => {
    const inputId = 'field-' + block.id + (id === 'text' ? '' : '.' + id);
    const errorId = inputId + '-error';
    const error = issue?.error.field === id ? t(issue.error.message) : '';
    const attrs = ' id="' + inputId + '" name="' + id + '"' + (required ? ' required' : '') +
      (error ? invalidControl(errorId) : '');
    return '<div><label for="' + inputId + '">' + esc(t(label)) + '</label> ' +
      input(attrs, issue?.data.get(id) ?? '') + (error ? fieldMessage(errorId, error) : '') + '</div>';
  };
  const textInput = (attrs, value, rules) => '<input' + attrs + rules + (value ? ' value="' + esc(value) + '"' : '') + '>';
  const select = (attrs, value, placeholder, options) => '<select' + attrs + '><option value="">' + esc(t(placeholder)) +
    '</option>' + options.map(([key, label]) => '<option value="' + esc(key) + '"' +
      (key === value.trim() ? ' selected' : '') + '>' + esc(label) + '</option>').join('') + '</select>';
  const title = field({ id: 'text', label: block.fieldLabel, required: true }, (attrs, value) => textInput(attrs, value, ' maxlength="200"'));
  const references = (block.referenceFields ?? []).map(config => field(config, (attrs, value) =>
    select(attrs, value, 'Select a record', readEntity(config.target).map(row => [row.id, recordLabel(row, entities.get(config.target))])))).join('');
  const strings = (block.textFields ?? []).map(config => field(config, (attrs, value) => config.choices ?
    select(attrs, value, 'Select an option', config.choices.map(choice => [choice, t(choice)])) : textInput(attrs, value, ' maxlength="100"'))).join('');
  const numbers = (block.numberFields ?? []).map(config => field(config, (attrs, value) =>
    textInput(attrs, value, issue ? ' inputmode="decimal"' : ' type="number" step="any"'))).join('');
  return '<form class="workflow-entry" method="post" action="' + route + '">' + focusControl +
    title + references + strings + numbers + '<button type="submit">' + esc(t('Submit')) + '</button></form>';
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
    const { appId, readRecords, locale, actor, formIssue } = context;
    const { t } = locale;
    const route = '/' + appId + '/' + block.id;
    const issue = formIssue?.blockId === block.id ? formIssue : undefined;
    const intakeIssue = issue && !issue.recordId ? issue : undefined;
    const result = pageRecords(block, readRecords(block.id), context);
    const issueOnRow = issue?.recordId && result.rows.some(record => record.id === issue.recordId);
    const notice = issue && !issueOnRow && (!intakeIssue || !issue.error.field) ? formMessage(t(issue.error.message)) : '';
    const rows = result.rows.map(record => {
      const current = block.states.find(state => state.id === record.state);
      const timed = record.run?.timer?.status === 'waiting' ? record.run.timer.next : null;
      const actions = (canReview(block, actor, record) ? current?.next ?? [] : []).filter(next => next !== timed).map(next => {
        const label = t(block.states.find(state => state.id === next).label);
        return '<button aria-label="' + esc(label + ' · ' + record.text) + '" name="next" value="' + esc(next) + '">' + esc(label) + '</button>';
      }).join('');
      const anchor = recordAnchor(block, record.id);
      const rowError = issueOnRow && issue.recordId === record.id ? issue.error : undefined;
      const confirm = actions && isApprovalState(block, record.state);
      const confirmError = confirm && rowError?.field === 'approved';
      const confirmLabel = t('Confirm approval decision');
      const confirmInput = confirm ? '<label><input type="checkbox" name="approved" value="yes" required aria-label="' +
        esc(confirmLabel + ' · ' + record.text) + '"' + (confirmError ? invalidControl(anchor + '-error') : '') +
        (rowError && issue.data.get('approved') === 'yes' ? ' checked' : '') + '> ' + esc(confirmLabel) + '</label>' : '';
      const values = workflowFields(block).filter(field => record.values?.[field.id] !== undefined)
        .map(field => '<div><dt>' + esc(t(field.label)) + '</dt><dd>' + esc(workflowValue(field, record.values[field.id], context)) + '</dd></div>').join('');
      return '<li id="' + esc(anchor) + '" tabindex="-1"><div class="workflow-record-heading"><strong>' + esc(record.text) + '</strong><span class="record-state">' +
        esc(current ? t(current.label) : record.state) + '</span></div>' +
        (values ? '<dl class="workflow-values">' + values + '</dl>' : '') + describeRun(block, record, locale) +
        (rowError && !confirmError ? formMessage(t(rowError.message)) : '') +
        (actions ? '<form method="post" action="' + route + '/' + esc(record.id) + esc(result.actionQuery) + '">' + focusControl +
          '<input type="hidden" name="current" value="' + esc(record.state) + '">' + confirmInput +
          (confirmError ? fieldMessage(anchor + '-error', t(rowError.message)) : '') + actions + '</form>' : '') + '</li>';
    }).join('');
    const intake = canSubmit(block, actor) ? renderIntake(block, route, context, intakeIssue) :
      '<p>Review-only view. This account cannot submit requests.</p>';
    return '<section><h2>' + esc(t(block.heading)) + '</h2>' + notice + intake +
      (rows ? '<ul class="workflow-rows">' + rows + '</ul>' : '<p class="empty-state">' + esc(t('No records yet.')) + '</p>') + result.controls + '</section>';
  },
  action(block, { segments, data, readRecords, saveRecords, readEntity, actor, now = Date.now }) {
    // From read through save there is no await: one server process serializes these mutations.
    if (segments.length > 1) return { status: 404, message: 'Route not found.' };
    const [recordId] = segments;
    if (!recordId && !canSubmit(block, actor)) return { status: 403, message: 'This account cannot submit requests.' };
    if (recordId && block.access && !hasRole(actor, block.access.reviewRoles)) return { status: 403, message: 'This account cannot review requests.' };
    const rows = readRecords();
    let savedId = recordId;
    if (!recordId) {
      const value = data.get('text')?.trim();
      if (!value || value.length > 200) return { status: 422, message: 'Enter 1 to 200 characters.', field: 'text' };
      if (rows.length >= 1000) return { status: 409, message: 'This local demo supports 1,000 records per workflow.' };
      const numeric = readWorkflowNumbers(block, data);
      if (numeric.error) return { status: 422, message: numeric.error, field: numeric.field };
      const newRow = { id: randomUUID(), text: value, state: block.initial, ...(block.access ? { createdBy: actor.id } : {}) };
      const strings = readWorkflowTextFields(block, data);
      if (strings.error) return { status: 422, message: strings.error, field: strings.field };
      const refs = readWorkflowReferences(block, data, readEntity);
      if (refs.error) return { status: 422, message: refs.error, field: refs.field };
      const values = { ...strings.values, ...numeric.values, ...refs.values };
      if (Object.keys(values).length) newRow.values = values;
      const result = runWorkflowEvent(block, 'created', newRow);
      if (result.error) return result.error;
      const conflict = checkExclusiveActive(block, result.record, rows);
      if (conflict) return { ...conflict, field: block.exclusiveActive.field };
      const entered = enterDurableState(block, result.record, undefined, now());
      if (entered.error) return entered.error;
      rows.push(entered.record);
      savedId = entered.record.id;
    } else {
      const row = rows.find(record => record.id === recordId);
      if (!row) return { status: 404, message: 'Record not found.' };
      if (block.access && !canReview(block, actor, row)) return { status: 403, message: 'A reviewer must be authorized and cannot review their own request.' };
      const current = block.states.find(state => state.id === row.state);
      const next = data.get('next');
      if (data.get('current') !== row.state || !current?.next?.includes(next)) {
        return { status: 409, message: 'This transition is no longer available. Review the current status.' };
      }
      if (row.run?.timer?.status === 'waiting' && row.run.timer.next === next) {
        return { status: 409, message: 'This transition is scheduled by the timer.' };
      }
      if (isApprovalState(block, row.state) && data.get('approved') !== 'yes') {
        return { status: 422, message: 'Confirm the approval decision first.', field: 'approved' };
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
    if (data.get('_sintheto_focus') === 'record') return { focus: recordAnchor(block, savedId) };
  },
  tick(block, { now, readRecords, saveRecords, writeReceipt }) {
    if (!block.durable) return;
    const rows = readRecords();
    const advanced = rows.map(row => tickDurableRecord(block, row, now, writeReceipt));
    if (advanced.some((row, index) => row !== rows[index])) saveRecords(advanced);
  }
};
