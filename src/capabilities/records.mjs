import { pagePath } from '../application.mjs';
import { esc } from '../render.mjs';
import { deadlineMarkup } from '../workflow-deadline.mjs';
import { workflowFields, workflowValue } from '../workflow-fields.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

function validateColumns(block, at) {
  if (!Object.hasOwn(block, 'columns')) return;
  list(block.columns, at + '.columns');
  if (block.columns.length > 8 || new Set(block.columns).size !== block.columns.length) fail(at + ': invalid record columns');
  for (const field of block.columns) id(field, at + '.column');
}
function requireColumns(block, workflow, at) {
  const fields = workflowFields(workflow);
  if ((block.columns ?? []).some(key => !fields.some(field => field.id === key))) fail(at + ': columns must refer to workflow fields');
}
function selectFields(block, workflow) {
  return (block.columns ?? []).map(key => workflowFields(workflow).find(field => field.id === key));
}
const stepLabel = (step, t) => t(step.label ?? ({
  submitted: 'Submitted', timer: 'Timer advanced', decision: 'Status changed', assignment: 'Assignee changed'
})[step.kind], step.label ? undefined : 'workflow.step.' + step.kind);

function latestActivity(record, { t, dateLabel }) {
  const step = record.history?.at(-1);
  if (!step) return esc(t('No history recorded', 'workflow.noHistory'));
  const stamp = Date.parse(step.at);
  return esc(stepLabel(step, t)) + (Number.isFinite(stamp) ?
    ' · <time datetime="' + esc(step.at) + '">' + esc(dateLabel(stamp)) + '</time>' : '');
}

export const recordsCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'source', 'detailPage', 'columns'], at);
    text(block.heading, at + '.heading');
    id(block.source, at + '.source'); id(block.detailPage, at + '.detailPage');
    validateColumns(block, at);
  },
  validateLinks(block, { pages, workflows, at }) {
    if (!workflows.has(block.source)) fail(at + ': source must refer to a workflow in this app');
    requireColumns(block, workflows.get(block.source), at);
    if (pages.get(block.detailPage)?.recordSource !== block.source) {
      fail(at + ': detailPage must point to a record page with the same source');
    }
  },
  render(block, context) {
    const { appId, appPrefix, readRecords, workflowDefinition, locale } = context;
    const saved = readRecords(block.source);
    if (block.columns && saved.length) {
      const workflow = workflowDefinition(block.source);
      const fields = selectFields(block, workflow);
      const sorted = saved.slice().reverse();
      const extras = record => [
        ...(workflow.deadline ? [['Due', deadlineMarkup(workflow, record, context)]] : []),
        ...(workflow.assignment ? [['Latest activity', latestActivity(record, locale)]] : [])
      ];
      const headers = extras(sorted[0]).map(([label]) => '<th scope="col">' + esc(locale.t(label)) + '</th>').join('');
      const stateLabel = record => locale.t(workflow.states.find(state => state.id === record.state)?.label ?? record.state);
      const href = record => esc(pagePath(appId, block.detailPage, record.id, appPrefix));
      const body = sorted.map(record =>
        '<tr><td><a href="' + href(record) + '">' + esc(record.text) + '</a></td><td><span class="record-state">' +
        esc(stateLabel(record)) + '</span></td>' +
        fields.map(field => '<td>' + esc(workflowValue(field, record.values?.[field.id], context)) + '</td>').join('') +
        extras(record).map(([, html]) => '<td>' + html + '</td>').join('') + '</tr>'
      ).join('');
      const cards = sorted.map(record => '<li><a href="' + href(record) + '">' + esc(record.text) +
        '</a> <span class="record-state">' + esc(stateLabel(record)) + '</span><dl>' + fields.map(field => '<div><dt>' + esc(locale.t(field.label)) +
          '</dt><dd>' + esc(workflowValue(field, record.values?.[field.id], context)) + '</dd></div>').join('') +
        extras(record).map(([label, html]) => '<div><dt>' + esc(locale.t(label)) + '</dt><dd>' + html + '</dd></div>').join('') +
        '</dl></li>').join('');
      return '<section><h2>' + esc(locale.t(block.heading)) + '</h2><div class="entity-table workflow-register-table"><table><caption>' +
        esc(locale.t(block.heading)) + ' · ' + esc(locale.t('newest first', 'records.newestFirst')) +
        '</caption><thead><tr><th scope="col">' + esc(locale.t('Request', 'workflow.request')) + '</th><th scope="col">' +
        esc(locale.t('Status', 'workflow.status')) + '</th>' +
        fields.map(field => '<th scope="col">' + esc(locale.t(field.label)) + '</th>').join('') +
        headers + '</tr></thead><tbody>' + body + '</tbody></table></div><ul class="workflow-register-cards">' + cards + '</ul></section>';
    }
    const rows = saved.map(record =>
      '<li><a href="' + esc(pagePath(appId, block.detailPage, record.id, appPrefix)) + '">' + esc(record.text) + '</a></li>'
    );
    return '<section><h2>' + esc(locale.t(block.heading)) + '</h2>' +
      (rows.length ? '<ul class="records-list">' + rows.join('') + '</ul>' : '<p class="empty-state">' + esc(locale.t('No records yet.', 'workflow.noRecords')) + '</p>') + '</section>';
  }
};

function renderHistory(record, workflow, { t, dateLabel }) {
  if (!workflow?.decisionActions && !workflow?.assignment && !record.history?.length) return '';
  const entries = [...(record.history ?? [])].reverse().map(step => {
    const state = key => t(workflow.states.find(entry => entry.id === key)?.label ?? key);
    const label = stepLabel(step, t);
    const states = step.assignment ?
      (step.assignment.fromLabel ?? t(step.assignment.fromId ? 'Unavailable record' : 'Unassigned')) + ' → ' + step.assignment.toLabel :
      (step.from ? state(step.from) + ' → ' : '') + state(step.to);
    return '<li><div><strong>' + esc(label) + '</strong> <span>' + esc(states) +
      '</span></div><p><time datetime="' + esc(step.at) + '">' + esc(dateLabel(Date.parse(step.at))) + '</time>' +
      (step.actorId ? ' · ' + esc(step.actorId) : '') + '</p>' +
      (step.reason ? '<p class="workflow-history-reason">' + esc(step.reason) + '</p>' : '') + '</li>';
  }).join('');
  return '<div class="workflow-history"><h3>' + esc(workflow?.assignment ? t('Work history', 'workflow.workHistory') : t('Decision history', 'workflow.decisionHistory')) + '</h3>' +
    (entries ? '<ol>' + entries + '</ol>' : '<p>' + esc(t('No history has been recorded for this request.', 'workflow.noRecordHistory')) + '</p>') +
    (record.historyTruncated ? '<p>' + esc(t('Earlier entries are not shown.', 'workflow.historyTruncated')) + '</p>' : '') + '</div>';
}

export const recordCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'columns'], at);
    text(block.heading, at + '.heading');
    validateColumns(block, at);
  },
  validateLinks(block, { page, workflows, at }) {
    if (!page.recordSource) fail(at + ': a record block requires a record page');
    requireColumns(block, workflows.get(page.recordSource), at);
  },
  render(block, context) {
    const { record, workflowDefinition, recordSource, locale } = context;
    const workflow = workflowDefinition?.(recordSource);
    const history = renderHistory(record, workflow, locale);
    if (block.columns && workflow) {
      const state = workflow.states.find(entry => entry.id === record.state)?.label ?? record.state;
      const facts = selectFields(block, workflow).map(field => '<div><dt>' + esc(locale.t(field.label)) + '</dt><dd>' +
        esc(workflowValue(field, record.values?.[field.id], context)) + '</dd></div>').join('');
      const deadline = workflow.deadline ?
        '<div><dt>' + esc(locale.t('Due', 'workflow.due')) + '</dt><dd>' + deadlineMarkup(workflow, record, context) + '</dd></div>' : '';
      const stamp = !record.history?.length && workflow.access && record.lastDecision ?
        '<p>Last decision: <strong>' + esc(record.lastDecision.actorId) + '</strong> · <time datetime="' +
          esc(record.lastDecision.at) + '">' + esc(record.lastDecision.at) + '</time></p>' : '';
      return '<section><p>' + esc(locale.t('Status', 'workflow.status')) + ': ' + esc(locale.t(state)) + '</p><h2>' + esc(record.text) +
        '</h2><dl class="record-facts">' + facts + deadline + '</dl>' + stamp + history + '</section>';
    }
    return '<section><h2>' + esc(locale.t(block.heading)) + '</h2><p>' + esc(record.text) + '</p><p>' + esc(locale.t('Status', 'workflow.status')) + ': ' +
      esc(record.state) + '</p>' + history + '</section>';
  }
};
