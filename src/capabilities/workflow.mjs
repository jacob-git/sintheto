import { canReview, canSubmit, filterWorkflowRecords, hasRole, validateWorkflowAccess } from '../access.mjs';
import { pagePath, walkBlocks } from '../application.mjs';
import { randomUUID } from 'node:crypto';
import { workflowTextLimit, workflowTitleLimit } from '../form-limits.mjs';
import { fingerprint } from '../fingerprint.mjs';
import { recordLabel } from '../entities.mjs';
import { confirmationDescription, confirmationMarkup, esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { checkExclusiveActive, readWorkflowReferences, readWorkflowTextFields, validateWorkflowReferences, validateWorkflowTextFields, workflowFields, workflowValue } from '../workflow-fields.mjs';
import { deadlineMarkup, deadlineMatches, initialDeadline, validateDeadline } from '../workflow-deadline.mjs';
import { assigneeInput, assignmentField, canChangeAssignment, prepareAssignment, validateAssignment } from '../workflow-assignment.mjs';
import { reasonLimit, rememberWorkflowStep, validateDecisionActions } from '../workflow-history.mjs';
import { readWorkflowNumbers, runWorkflowEvent, validateWorkflowRules } from '../workflow-rules.mjs';

import { advanceDurableTimer, deliverDurableReceipts, enterDurableState, isApprovalState, validateDurable } from '../workflow-durable.mjs';

function describeRun(block, record, { t, date }) {
  if (!record.run) return '';
  const pieces = [];
  if (isApprovalState(block, record.state)) pieces.push(t('Awaiting human confirmation', 'workflow.awaitingHuman'));
  const timer = record.run.timer;
  if (timer) pieces.push(timer.status === 'waiting'
    ? t('Timer due', 'workflow.timerDue') + ' ' + date(timer.dueAt)
    : t('Timer blocked', 'workflow.timerBlocked'));
  for (const job of record.run.jobs) {
    if (job.status === 'completed') pieces.push(t('Receipt written', 'workflow.receiptWritten'));
    else if (job.status === 'failed') pieces.push('Receipt failed after ' + job.attempts + ' attempts');
    else if (job.attempts) pieces.push('Receipt retry pending (attempts: ' + job.attempts + ')');
    else pieces.push(t('Receipt pending', 'workflow.receiptPending'));
  }
  return pieces.length ? '<p class="workflow-run">' + esc(t('Run', 'workflow.run')) + ': ' + esc(pieces.join(' · ')) + '</p>' : '';
}

const revisionField = '_sintheto_revision';
// Receipt acknowledgements do not invalidate the decision if the workflow
// did not change state. The visit ID rotates on human and timed transitions.
const decisionRevision = row => fingerprint([row.id, row.state, row.revision ?? null]);

const pageKey = block => block.id + '.page';
const searchKey = block => block.id + '.q';
const stateKey = block => block.id + '.state';
const deadlineKey = block => block.id + '.deadline';
const queueAnchor = block => 'workflow-filters-' + block.id;
export const maxQueueStatusGroup = 12;
export function workflowMetricQuery(block, states) {
  const state = states?.join(',') ?? (block.queuePriority ? '*' : '');
  return (state ? '?' + new URLSearchParams([[stateKey(block), state]]) : '') + '#' + queueAnchor(block);
}
const requestedPage = (block, query) => {
  const raw = query?.get(pageKey(block));
  return /^\d{1,6}$/.test(raw ?? '') && Number(raw) > 0 ? Number(raw) : 1;
};
function queueFilters(block, query) {
  if (!block.queueFilters) return { term: '', state: '' };
  const term = (query?.get(searchKey(block)) ?? '').trim().slice(0, 100);
  const requested = query?.get(stateKey(block));
  const all = Boolean(block.queuePriority && requested === '*');
  const candidates = !all && requested?.length <= maxQueueStatusGroup * 49 ? requested.split(',') : [];
  const states = candidates.length <= maxQueueStatusGroup && new Set(candidates).size === candidates.length &&
    candidates.every(state => block.states.some(entry => entry.id === state)) ? candidates : [];
  const deadline = block.deadline && query?.get(deadlineKey(block));
  return { term, all, state: states.join(','), states,
    deadline: deadline === 'overdue' || deadline === 'escalation' && block.deadline.escalationHours ? deadline : '' };
}
function queueQuery(block, { term, state, all, deadline }, page) {
  const params = new URLSearchParams();
  if (term) params.set(searchKey(block), term);
  if (state || all) params.set(stateKey(block), all ? '*' : state);
  if (deadline) params.set(deadlineKey(block), deadline);
  if (block.pageSize && page > 1) params.set(pageKey(block), String(page));
  return params.size ? '?' + params : '';
}
const matchesQueue = (block, record, { term, state, states, all, deadline }, at) =>
  (state ? states.includes(record.state) : all || !block.queuePriority || block.queuePriority.includes(record.state)) &&
  (!term || record.text.toLowerCase().includes(term.toLowerCase())) && deadlineMatches(block, record, at, deadline);
export function workflowReturnQuery(block, query, isTransition) {
  return isTransition ? queueQuery(block, queueFilters(block, query), requestedPage(block, query)) : '';
}

function filterForm(block, path, query, filters, count, { t, number }, summary) {
  if (!block.queueFilters) return '';
  const controls = new Set([pageKey(block), searchKey(block), stateKey(block), ...(block.deadline ? [deadlineKey(block)] : [])]);
  const retained = [...(query ?? [])].filter(([key]) => !controls.has(key));
  const inputs = retained.map(([key, value]) => '<input type="hidden" name="' + esc(key) + '" value="' + esc(value) + '">').join('');
  const remaining = new URLSearchParams(retained);
  const clear = filters.term || filters.state || filters.all || filters.deadline ? '<a href="' + esc(path + (remaining.size ? '?' + remaining : '')) + '">' + esc(t('Clear filters', 'queue.clear')) + '</a>' : '';
  const options = block.states.map(({ id, label }) => '<option value="' + id + '"' + (filters.state === id ? ' selected' : '') +
    '>' + esc(t(label)) + '</option>').join('');
  const group = filters.states?.length > 1 ? '<option value="' + esc(filters.state) + '" selected>' +
    esc(t('Selected statuses', 'queue.selectedStatuses') + ' (' + number(filters.states.length) + ')') + '</option>' : '';
  const groupId = queueAnchor(block) + '-statuses';
  const groupHelp = group ? '<p class="workflow-result-count" id="' + groupId + '">' + esc(t('Showing statuses', 'queue.showingStatuses') + ': ' +
    filters.states.map(id => t(block.states.find(state => state.id === id).label)).join(', ')) + '</p>' : '';
  return '<div class="workflow-filter-panel"><form class="workflow-filters" id="' + queueAnchor(block) + '" tabindex="-1" ' +
    'method="get" action="' + esc(path) + '" aria-label="' + esc(t('Filter requests', 'queue.filters')) + '"' +
    (summary ? confirmationDescription : '') + '>' + (summary ?? '') + inputs +
    '<label>' + esc(t('Search requests', 'queue.search')) + ' <input type="search" name="' + searchKey(block) + '" maxlength="100" value="' + esc(filters.term) + '"></label>' +
    '<label>' + esc(t('Status', 'workflow.status')) + ' <select name="' + stateKey(block) + '"' +
    (group ? ' aria-describedby="' + groupId + '"' : '') + '><option value="">' + esc((block.queuePriority ? t('Priority statuses', 'queue.priorityStatuses') : t('All statuses', 'queue.allStatuses'))) + '</option>' +
    (block.queuePriority ? '<option value="*"' + (filters.all ? ' selected' : '') + '>' + esc(t('All statuses', 'queue.allStatuses')) + '</option>' : '') + group + options + '</select></label>' +
    (block.deadline ? '<label>' + esc(t('Deadline', 'queue.deadline')) + ' <select name="' + deadlineKey(block) + '">' +
      '<option value="">' + esc(t('All deadlines', 'queue.allDeadlines')) + '</option>' +
      '<option value="overdue"' + (filters.deadline === 'overdue' ? ' selected' : '') + '>' + esc(t('Overdue', 'workflow.overdue')) + '</option>' +
      (block.deadline.escalationHours ? '<option value="escalation"' + (filters.deadline === 'escalation' ? ' selected' : '') +
        '>' + esc(t('Needs escalation', 'workflow.needsEscalation')) + '</option>' : '') + '</select></label>' : '') +
    '<button type="submit">' + esc(t('Apply filters', 'queue.apply')) + '</button>' + clear + '</form>' + groupHelp +
    '<p class="workflow-result-count">' + esc(count === 1 ? t('{count} ' + t('matching request'), 'queue.resultOne', { count: number(count) }) :
      t('{count} ' + t('matching requests'), 'queue.resultMany', { count: number(count) })) + '</p></div>';
}

function orderedQueue(block, authorizedRecords, filters, at) {
  const records = filters.term || filters.state || filters.deadline || block.queuePriority ?
    authorizedRecords.filter(row => matchesQueue(block, row, filters, at)) : authorizedRecords;
  if (!block.queuePriority) return block.pageSize ? records.slice().reverse() : records;
  const ranks = new Map(block.queuePriority.map((state, index) => [state, index]));
  const rank = record => ranks.get(record.state) ?? ranks.size;
  return records.reverse().sort((a, b) => rank(a) - rank(b));
}

function visibleQueue(block, ordered, query) {
  const last = block.pageSize ? Math.max(1, Math.ceil(ordered.length / block.pageSize)) : 1;
  const active = Math.min(requestedPage(block, query), last);
  if (!block.pageSize) return { last, active, rows: ordered };
  const start = (active - 1) * block.pageSize;
  const rows = ordered.slice(start, start + block.pageSize);
  return { last, active, rows };
}

function pageRecords(block, authorizedRecords, { appId, appPrefix, pageId, query, locale, confirmation, renderedAt = Date.now() }) {
  const filters = queueFilters(block, query);
  const ordered = orderedQueue(block, authorizedRecords, filters, renderedAt);
  const { last, active, rows } = visibleQueue(block, ordered, query);
  const path = pagePath(appId, pageId, undefined, appPrefix);
  const shown = confirmation?.blockId === block.id ? confirmation : undefined;
  const confirmationRow = shown && rows.some(record => record.id === shown.recordId) ? shown.recordId : undefined;
  const summary = shown && !confirmationRow ? confirmationMarkup(locale.t(shown.message, shown.messageId)) : undefined;
  const form = filterForm(block, path, query, filters, ordered.length, locale, summary);
  const empty = filters.term || filters.state || filters.all || filters.deadline ? 'No requests match these filters.' :
    block.queuePriority ? 'No requests in the priority queue.' : 'No records yet.';
  const emptyId = filters.term || filters.state || filters.all || filters.deadline ? 'queue.noMatches' :
    block.queuePriority ? 'queue.noPriority' : 'workflow.noRecords';
  const view = { rows, form, empty: locale.t(empty, emptyId), confirmationRow, summary: block.queueFilters ? '' : summary ?? '' };
  if (!block.pageSize) return { ...view, controls: '', actionQuery: queueQuery(block, filters, 1) };
  const { t, number } = locale;
  const link = (page, label, messageId) => {
    const next = new URLSearchParams(query);
    if (page === 1) next.delete(pageKey(block));
    else next.set(pageKey(block), String(page));
    return '<a href="' + esc(path + (next.size ? '?' + next : '')) + '">' + esc(t(label, messageId)) + '</a>';
  };
  const controls = last === 1 ? '' : '<nav class="workflow-pagination" aria-label="' +
    esc(t(block.heading) + ' · ' + t('Pages', 'queue.pages')) + '">' +
    (active > 1 ? link(active - 1, 'Previous', 'queue.previous') : '') +
    '<span>' + esc(t(t('Page') + ' {page} ' + t('of') + ' {total}', 'queue.pageOf', { page: number(active), total: number(last) })) + '</span>' +
    (active < last ? link(active + 1, 'Next', 'queue.next') : '') + '</nav>';
  return { ...view, controls, actionQuery: queueQuery(block, filters, active) };
}

const focusControl = '<input type="hidden" name="_sintheto_focus" value="record">';
const recordAnchor = (block, recordId) => 'workflow-' + block.id + '.' + recordId;
const invalidControl = errorId => ' aria-invalid="true" aria-describedby="' + esc(errorId) + '" autofocus';
const fieldMessage = (id, message) => '<span class="workflow-field-error" id="' + esc(id) + '">' + esc(message) + '</span>';
const formMessage = message => '<p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' + esc(message) + '</p>';

function feedbackText(t, error, label) {
  if (error.fieldMessage && label) {
    const field = t(label);
    const localized = t(error.fieldMessage, error.messageId, { field });
    const english = error.fieldMessage.replace('{field}', label);
    // Older dictionaries can still translate the original fully composed sentence.
    return localized === english ? t(error.message) : localized;
  }
  return t(error.message, error.messageId);
}

function renderIntake(block, route, { locale: { t }, entities, readEntity }, issue) {
  const field = ({ id, label, required }, input) => {
    const inputId = 'field-' + block.id + (id === 'text' ? '' : '.' + id);
    const errorId = inputId + '-error';
    const error = issue?.error.field === id ? feedbackText(t, issue.error, label) : '';
    const attrs = ' id="' + inputId + '" name="' + id + '"' + (required ? ' required' : '') +
      (error ? invalidControl(errorId) : '');
    return '<div><label for="' + inputId + '">' + esc(t(label)) + '</label> ' +
      input(attrs, issue?.data.get(id) ?? '') + (error ? fieldMessage(errorId, error) : '') + '</div>';
  };
  const textInput = (attrs, value, rules) => '<input' + attrs + rules + (value ? ' value="' + esc(value) + '"' : '') + '>';
  const select = (attrs, value, placeholder, messageId, options) => '<select' + attrs + '><option value="">' + esc(t(placeholder, messageId)) +
    '</option>' + options.map(([key, label]) => '<option value="' + esc(key) + '"' +
      (key === value.trim() ? ' selected' : '') + '>' + esc(label) + '</option>').join('') + '</select>';
  const title = field({ id: 'text', label: block.fieldLabel, required: true }, (attrs, value) => textInput(attrs, value, ' maxlength="' + workflowTitleLimit + '"'));
  const references = (block.referenceFields ?? []).filter(config => config.id !== block.assignment?.field).map(config => field(config, (attrs, value) =>
    select(attrs, value, 'Select a record', 'workflow.selectRecord', readEntity(config.target).map(row => [row.id, recordLabel(row, entities.get(config.target))])))).join('');
  const strings = (block.textFields ?? []).map(config => field(config, (attrs, value) => config.choices ?
    select(attrs, value, 'Select an option', 'workflow.selectOption', config.choices.map(choice => [choice, t(choice)])) : textInput(attrs, value, ' maxlength="' + workflowTextLimit + '"'))).join('');
  const numbers = (block.numberFields ?? []).map(config => field(config, (attrs, value) =>
    textInput(attrs, value, issue ? ' inputmode="decimal"' : ' type="number" step="any"'))).join('');
  return '<form class="workflow-entry" method="post" action="' + route + '">' + focusControl +
    title + references + strings + numbers + '<button type="submit">' + esc((block.intakePage ? t('Submit and view request', 'workflow.submitAndView') : t('Submit', 'workflow.submit'))) + '</button></form>';
}

export const workflowCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'fieldLabel', 'initial', 'states', 'numberFields', 'textFields', 'referenceFields', 'assignment', 'deadline', 'exclusiveActive', 'events', 'durable', 'access', 'pageSize', 'queueFilters', 'compactDecisions', 'decisionActions', 'queuePriority', 'intakePage', 'detailPage'], at);
    text(block.heading, at + '.heading');
    if (Object.hasOwn(block, 'pageSize') && (!Number.isInteger(block.pageSize) || block.pageSize < 1 || block.pageSize > 100)) {
      fail(at + ': pageSize must be an integer from 1 to 100');
    }
    if (Object.hasOwn(block, 'compactDecisions') && typeof block.compactDecisions !== 'boolean') fail(at + ': compactDecisions must be true or false');
    if (Object.hasOwn(block, 'queueFilters') && typeof block.queueFilters !== 'boolean') fail(at + ': queueFilters must be true or false');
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
    for (const field of ['intakePage', 'detailPage']) if (Object.hasOwn(block, field)) id(block[field], at + '.' + field);
    if (block.intakePage && !block.detailPage) fail(at + ': split intake needs a detail page');
    if (Object.hasOwn(block, 'queuePriority')) {
      list(block.queuePriority, at + '.queuePriority');
      if (!block.queueFilters || new Set(block.queuePriority).size !== block.queuePriority.length ||
          block.queuePriority.some(state => !states.has(state))) fail(at + ': queuePriority requires filters and distinct declared states');
    }
    validateWorkflowRules(block, at, states);
    validateWorkflowTextFields(block, at);
    validateDurable(block, at);
    validateDecisionActions(block, at);
    validateWorkflowAccess(block, at);
    validateWorkflowReferences(block, at, states);
    validateAssignment(block, at, states);
    validateDeadline(block, at, states);
  },
  validateLinks(block, { entities, pages, page, registry, at }) {
    if (block.detailPage && pages.get(block.detailPage)?.recordSource !== block.id) {
      fail(at + ': detailPage must show records from this workflow');
    }
    if (block.intakePage) {
      const intake = pages.get(block.intakePage);
      const count = intake && [...walkBlocks(intake.blocks, registry)]
        .filter(({ block: view }) => view.type === 'workflow-intake' && view.source === block.id).length;
      if (!intake || intake === page || intake.recordSource || count !== 1) {
        fail(at + ': intakePage must be a separate page with one matching workflow-intake block');
      }
    }
    for (const [index, field] of (block.referenceFields ?? []).entries()) {
      if (!entities.has(field.target)) fail(at + ': workflow reference target must be a declared entity',
        { path: at + '.referenceFields[' + index + '].target', code: 'entity-reference' });
    }
  },
  render(block, context) {
    const { appId, appPrefix = '', readRecords, locale, actor, formIssue, entities, readEntity } = context;
    const { t } = locale;
    const route = appPrefix + '/' + appId + '/' + block.id;
    const issue = formIssue?.blockId === block.id ? formIssue : undefined;
    const intakeIssue = issue && !issue.recordId ? issue : undefined;
    const result = pageRecords(block, readRecords(block.id), context);
    const issueOnRow = issue?.recordId && result.rows.some(record => record.id === issue.recordId);
    const feedback = error => {
      if (error.code !== 'workflow-revision-conflict') return formMessage(feedbackText(t, error));
      const label = block.states.find(state => state.id === error.currentState)?.label ?? error.currentState;
      const target = block.detailPage ? pagePath(appId, block.detailPage, issue.recordId, appPrefix) :
        pagePath(appId, context.pageId, undefined, appPrefix) + (block.queuePriority ? '?' + block.id + '.state=*' : '');
      return formMessage(feedbackText(t, error) + ' ' + t('Current status', 'workflow.currentStatus') + ': ' + t(label) + '.') +
        '<p><a href="' + esc(target) + '">' + esc((block.detailPage ? t('Review the current record', 'workflow.reviewCurrent') : t('Open the current queue', 'queue.openCurrent'))) + '</a></p>';
    };
    const notice = issue && !issueOnRow && (!intakeIssue || !issue.error.field) ? feedback(issue.error) : '';
    const assigned = assignmentField(block);
    const rows = result.rows.map(record => {
      const current = block.states.find(state => state.id === record.state);
      const timed = record.run?.timer?.status === 'waiting' ? record.run.timer.next : null;
      const reviewer = canReview(block, actor, record);
      const transitions = (reviewer ? current?.next ?? [] : []).filter(next => next !== timed);
      const anchor = recordAnchor(block, record.id);
      const rowError = issueOnRow && issue.recordId === record.id ? issue.error : undefined;
      const stale = rowError?.code === 'workflow-revision-conflict';
      const attempted = rowError && !stale ? issue.data.get('decision') : null;
      const mayAssign = reviewer && canChangeAssignment(block, record.state);
      const revision = transitions.length || mayAssign ? decisionRevision(record) : '';
      const named = transitions.map(next => block.decisionActions?.find(action => action.from === record.state && action.to === next))
        .filter(Boolean);
      const plain = transitions.filter(next => !named.some(action => action.to === next));
      const reasonError = rowError?.field === 'decisionReason' && named.some(action => action.id === attempted && action.reasonLabel);
      const confirmError = rowError?.field === 'approved' && isApprovalState(block, record.state) &&
        (attempted ? named.some(action => action.id === attempted) : plain.length > 0);
      const confirmLabel = t('Confirm approval decision', 'workflow.confirmDecision');
      function decisionForm(action, buttons) {
        const active = !!rowError && !stale && attempted === (action?.id ?? null);
        const focusId = anchor + (action ? '-' + action.id : '');
        const checkboxError = confirmError && active;
        const textareaError = reasonError && active;
        const confirmation = isApprovalState(block, record.state) ?
          '<label><input type="checkbox" name="approved" value="yes" required aria-label="' +
          esc(confirmLabel + ' · ' + record.text) + '"' + (checkboxError ? invalidControl(focusId + '-confirmation-error') : '') +
          (active && issue.data.get('approved') === 'yes' ? ' checked' : '') + '> ' + esc(confirmLabel) + '</label>' +
          (checkboxError ? fieldMessage(focusId + '-confirmation-error', feedbackText(t, rowError)) : '') : '';
        const reason = action?.reasonLabel ? '<label>' + esc(t(action.reasonLabel)) +
          ' <textarea name="decisionReason" rows="2" maxlength="' + reasonLimit + '" required' +
          (textareaError ? invalidControl(focusId + '-reason-error') : '') + '>' +
          (active ? esc((issue.data.get('decisionReason') ?? '').slice(0, reasonLimit)) : '') + '</textarea></label>' +
          (textareaError ? fieldMessage(focusId + '-reason-error', feedbackText(t, rowError)) : '') : '';
        return '<form' + (action?.reasonLabel ? ' class="workflow-decision-form"' : '') + ' method="post" action="' + route + '/' + esc(record.id) + esc(result.actionQuery) + '">' + focusControl +
          '<input type="hidden" name="' + revisionField + '" value="' + revision + '">' +
          '<input type="hidden" name="current" value="' + esc(record.state) + '">' +
          (action ? '<input type="hidden" name="decision" value="' + action.id + '">' : '') + reason + confirmation + buttons + '</form>';
      }
      const plainActions = plain.length ? decisionForm(null, plain.map(next => {
        const label = t(block.states.find(state => state.id === next).label);
        return '<button aria-label="' + esc(label + ' · ' + record.text) + '" name="next" value="' + esc(next) + '">' + esc(label) + '</button>';
      }).join('')) : '';
      const namedActions = named.map(action => {
        const label = t(action.label);
        const accessibleLabel = esc(label + ' · ' + record.text);
        const form = decisionForm(action, '<button type="submit" aria-label="' + accessibleLabel + '">' + esc(label) + '</button>');
        if (!block.compactDecisions) return form;
        // Native disclosure works without scripts. Open the attempted action
        // before browser autofocus runs on a returned validation error.
        return '<details name="' + esc(anchor + '-decisions') + '"' +
          (rowError && action.id === attempted ? ' open' : '') + '><summary aria-label="' +
          accessibleLabel + '">' + esc(label) + '</summary>' + form + '</details>';
      }).join('');
      let assignmentForm = '';
      if (mayAssign) {
        const currentOwner = record.values?.[assigned.id];
        const assignmentError = rowError && !stale && issue.data.has(assigneeInput);
        const choices = readEntity(assigned.target).filter(row => row.id !== currentOwner);
        const label = t(currentOwner ? 'Reassign request' : 'Assign request');
        const inputId = anchor + '-assignee';
        assignmentForm = '<div class="workflow-decision-options"><details' + (assignmentError ? ' open' : '') +
          '><summary aria-label="' + esc(label + ' · ' + record.text) + '">' + esc(label) + '</summary>' +
          (choices.length ? '<form method="post" action="' + route + '/' + esc(record.id) + esc(result.actionQuery) + '">' +
            focusControl + '<input type="hidden" name="' + revisionField + '" value="' + revision + '">' +
            '<label for="' + esc(inputId) + '">' + esc(t(assigned.label)) + '</label><select id="' + esc(inputId) +
            '" name="' + assigneeInput + '" required><option value="">' + esc(t('Select an assignee', 'workflow.selectAssignee')) + '</option>' +
            choices.map(row => '<option value="' + esc(row.id) + '">' + esc(recordLabel(row, entities.get(assigned.target))) +
              '</option>').join('') + '</select> <button type="submit">' + esc(t('Save assignment', 'workflow.saveAssignment')) + '</button></form>' :
            '<p>' + esc(t('No other assignees are registered.', 'workflow.noOtherAssignees')) + '</p>') + '</details></div>';
      }
      const actions = plainActions + (namedActions && block.compactDecisions ?
        '<div class="workflow-decision-options">' + namedActions + '</div>' : namedActions);
      const values = workflowFields(block).filter(field => record.values?.[field.id] !== undefined)
        .map(field => '<div><dt>' + esc(t(field.label)) + '</dt><dd>' + esc(workflowValue(field, record.values[field.id], context)) + '</dd></div>').join('');
      const confirmed = result.confirmationRow === record.id;
      const title = block.detailPage ?
        '<a href="' + esc(pagePath(appId, block.detailPage, record.id, appPrefix)) + '">' + esc(record.text) + '</a>' : esc(record.text);
      return '<li id="' + esc(anchor) + '" tabindex="-1"' + (confirmed ? confirmationDescription : '') +
        '><div class="workflow-record-heading"><strong>' + title + '</strong><span class="record-state">' +
        esc(current ? t(current.label) : record.state) + '</span></div>' +
        (confirmed ? confirmationMarkup(t(context.confirmation.message, context.confirmation.messageId)) : '') +
        (values ? '<dl class="workflow-values">' + values + '</dl>' : '') +
        (block.deadline ? '<p class="workflow-run">' + esc(t('Due', 'workflow.due')) + ': ' + deadlineMarkup(block, record, context) + '</p>' : '') +
        describeRun(block, record, locale) +
        (rowError && !confirmError && !reasonError ? feedback(rowError) : '') + assignmentForm + actions + '</li>';
    }).join('');
    const intake = block.intakePage ? '' : canSubmit(block, actor) ? renderIntake(block, route, context, intakeIssue) :
      '<p>' + esc(t('Review-only view. This account cannot submit requests.', 'workflow.reviewOnly')) + '</p>';
    const jump = block.queuePriority && result.rows.length ?
      '<p><a href="#' + esc(recordAnchor(block, result.rows[0].id)) + '">' + esc(t('Jump to first result', 'queue.firstResult')) + '</a></p>' : '';
    return '<section><h2>' + esc(t(block.heading)) + '</h2>' + notice + result.summary + intake + result.form + jump +
      (rows ? '<ul class="workflow-rows">' + rows + '</ul>' : '<p class="empty-state">' + esc(result.empty) + '</p>') + result.controls + '</section>';
  },
  action(block, { segments, data, query, readRecords, saveRecords, readEntity, entities, actor, now = Date.now, ruleTrace }) {
    // From read through save there is no await: one server process serializes these mutations.
    if (segments.length > 1) return { status: 404, message: 'Route not found.' };
    const [recordId] = segments;
    if (!recordId && !canSubmit(block, actor)) return { status: 403, message: 'This account cannot submit requests.' };
    if (recordId && block.access && !hasRole(actor, block.access.reviewRoles)) return { status: 403, message: 'This account cannot review requests.' };
    const rows = readRecords();
    let saved;
    if (!recordId) {
      if (block.assignment && (data.has(block.assignment.field) || data.has(assigneeInput))) {
        return { status: 422, message: 'Assign the request from the queue after submitting it.' };
      }
      const value = data.get('text')?.trim();
      if (!value || value.length > workflowTitleLimit) return { status: 422, message: 'Enter 1 to 200 characters.', messageId: 'workflow.titleLength', field: 'text' };
      if (rows.length >= 1000) return { status: 409, message: 'This local demo supports 1,000 records per workflow.', messageId: 'workflow.capacity' };
      const numeric = readWorkflowNumbers(block, data);
      if (numeric.error) return { status: 422, message: numeric.error, field: numeric.field, messageId: numeric.messageId, fieldMessage: numeric.fieldMessage };
      const newRow = { id: randomUUID(), text: value, state: block.initial, ...(block.access ? { createdBy: actor.id } : {}) };
      const strings = readWorkflowTextFields(block, data);
      if (strings.error) return { status: 422, message: strings.error, field: strings.field, messageId: strings.messageId, fieldMessage: strings.fieldMessage };
      const refs = readWorkflowReferences(block, data, readEntity);
      if (refs.error) return { status: 422, message: refs.error, field: refs.field, messageId: refs.messageId, fieldMessage: refs.fieldMessage };
      const values = { ...strings.values, ...numeric.values, ...refs.values };
      if (Object.keys(values).length) newRow.values = values;
      const result = runWorkflowEvent(block, 'created', newRow, ruleTrace, readEntity);
      if (result.error) return result.error;
      const conflict = checkExclusiveActive(block, result.record, rows);
      if (conflict) return { ...conflict, field: block.exclusiveActive.field };
      const at = now();
      if (block.deadline) {
        const deadline = initialDeadline(block, at);
        if (deadline.error) return { status: 422, message: deadline.error };
        result.record.dueAt = deadline.dueAt;
      }
      const entered = enterDurableState(block, result.record, undefined, at);
      if (entered.error) return entered.error;
      rememberWorkflowStep(block, entered.record, { kind: 'submitted', at, actor });
      rows.push(entered.record);
      saved = entered.record;
    } else {
      const row = rows.find(record => record.id === recordId);
      if (!row) return { status: 404, message: 'Record not found.' };
      if (block.access && !canReview(block, actor, row)) return { status: 403, message: 'A reviewer must be authorized and cannot review their own request.' };
      const revisions = data.getAll(revisionField);
      if (revisions.length !== 1 || revisions[0] !== decisionRevision(row)) {
        return { status: 409, code: 'workflow-revision-conflict', currentState: row.state,
          message: 'This decision was not saved. Review the current record before trying again.', messageId: 'workflow.staleDecision' };
      }
      if (data.has(assigneeInput)) {
        const outcome = prepareAssignment(block, row, data, { entities, readEntity });
        if (outcome.error) return outcome.error;
        if (!outcome.values) return {};
        Object.assign(row, { values: outcome.values, revision: randomUUID() });
        rememberWorkflowStep(block, row, { kind: 'assignment', at: now(), actor, assignment: outcome.assignment });
        saveRecords(rows);
        return { confirmation: { kind: 'assignment', recordId: row.id },
          ...(data.get('_sintheto_focus') === 'record' ? { focus: recordAnchor(block, row.id) } : {}) };
      }
      const current = block.states.find(state => state.id === row.state);
      const decision = data.get('decision');
      const named = decision === null ? undefined : block.decisionActions?.find(action => action.id === decision && action.from === row.state);
      const next = decision === null ? data.get('next') : named?.to;
      if (data.get('current') !== row.state || !current?.next?.includes(next) ||
          (!named && block.decisionActions?.some(action => action.from === row.state && action.to === next))) {
        return { status: 409, message: 'This transition is no longer available. Review the current status.', messageId: 'workflow.invalidTransition' };
      }
      if (row.run?.timer?.status === 'waiting' && row.run.timer.next === next) {
        return { status: 409, message: 'This transition is scheduled by the timer.', messageId: 'workflow.timedTransition' };
      }
      if (isApprovalState(block, row.state) && data.get('approved') !== 'yes') {
        return { status: 422, message: 'Confirm the approval decision first.', messageId: 'workflow.confirmRequired', field: 'approved' };
      }
      const reason = named?.reasonLabel ? data.get('decisionReason')?.trim() : undefined;
      if (named?.reasonLabel && (!reason || reason.length > reasonLimit)) {
        return { status: 422, message: 'Enter a decision reason of 1 to 300 characters.', messageId: 'workflow.reasonLength', field: 'decisionReason' };
      }
      const result = runWorkflowEvent(block, 'transitioned', { ...row, state: next }, undefined, readEntity);
      if (result.error) return result.error;
      const conflict = checkExclusiveActive(block, result.record, rows);
      if (conflict) return conflict;
      const at = now();
      const entered = enterDurableState(block, result.record, row.state, at);
      if (entered.error) return entered.error;
      rememberWorkflowStep(block, entered.record, { kind: 'decision', at, from: current.id, action: named, actor, reason });
      Object.assign(row, entered.record, { revision: randomUUID() });
      if (block.access) {
        row.lastDecision = { actorId: actor.id, at: new Date(at).toISOString(), from: current.id, to: row.state };
      }
      saved = row;
    }
    saveRecords(rows);
    const confirmation = { kind: recordId ? 'decision' : 'submitted', recordId: saved.id };
    if (!recordId && block.intakePage) return { createdRecord: saved.id, confirmation };
    if (data.get('_sintheto_focus') === 'record') {
      const returnQuery = recordId ? query : undefined; // Intake leaves queue filters behind.
      const visible = visibleQueue(block, orderedQueue(block, filterWorkflowRecords(block, rows, actor),
        queueFilters(block, returnQuery), now()), returnQuery).rows.some(record => record.id === saved.id);
      return { focus: visible || !block.queueFilters ? recordAnchor(block, saved.id) : queueAnchor(block), confirmation };
    }
    return { confirmation };
  },
  tick(block, { now, readRecords, saveRecords, readEntity, writeReceipt }) {
    if (!block.durable) return;
    const rows = readRecords();
    const advanced = rows.map(row => advanceDurableTimer(block, row, now, readEntity));
    // Commit transitions and pending IDs before exposing any receipts. A
    // failed acknowledgement save can replay only an already committed ID.
    if (advanced.some((row, index) => row !== rows[index])) saveRecords(advanced);
    const delivered = advanced.map(row => deliverDurableReceipts(row, now, writeReceipt));
    if (delivered.some((row, index) => row !== advanced[index])) saveRecords(delivered);
  }
};

export const workflowIntakeCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'source'], at);
    text(block.heading, at + '.heading');
    id(block.source, at + '.source');
  },
  validateLinks(block, { page, workflows, at }) {
    if (workflows.get(block.source)?.intakePage !== page.id) fail(at + ': source must point back to this intake page');
  },
  render(block, context) {
    const { appId, appPrefix = '', workflowDefinition, actor, formIssue, locale: { t } } = context;
    const workflow = workflowDefinition(block.source);
    const issue = formIssue?.blockId === workflow.id && !formIssue.recordId ? formIssue : undefined;
    const notice = issue && !issue.error.field ? formMessage(feedbackText(t, issue.error)) : '';
    const intake = canSubmit(workflow, actor) ? renderIntake(workflow, appPrefix + '/' + appId + '/' + workflow.id, context, issue) :
      '<p>' + esc(t('This account cannot submit requests.', 'workflow.cannotSubmit')) + '</p>';
    return '<section><h2>' + esc(t(block.heading)) + '</h2>' + notice + intake + '</section>';
  }
};
