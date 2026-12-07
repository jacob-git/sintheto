import { pagePath } from '../application.mjs';
import { esc } from '../render.mjs';
import { semanticTone } from '../ui-design.mjs';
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
const stepLabel = (step, t, msg) => step.label ? t(step.label) : msg(({
  submitted: 'workflow.history.submitted', timer: 'workflow.history.timer',
  decision: 'workflow.history.decision', assignment: 'workflow.history.assignment'
})[step.kind]);

function latestActivity(record, { t, msg, dateLabel }) {
  const step = record.history?.at(-1);
  if (!step) return esc(msg('workflow.history.noHistory'));
  const stamp = Date.parse(step.at);
  return esc(stepLabel(step, t, msg)) + (Number.isFinite(stamp) ?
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
    const { t, msg } = locale;
    const saved = readRecords(block.source);
    const heading = t(block.heading);
    if (block.columns && saved.length) {
      const workflow = workflowDefinition(block.source);
      const fields = selectFields(block, workflow);
      const sorted = saved.slice().reverse();
      const extras = record => [
        ...(workflow.deadline ? [[msg('workflow.due'), deadlineMarkup(workflow, record, context)]] : []),
        ...(workflow.assignment ? [[msg('workflow.register.latestActivity'), latestActivity(record, locale)]] : [])
      ];
      const headers = extras(sorted[0]).map(([label]) => '<th scope="col">' + esc(label) + '</th>').join('');
      const stateLabel = record => t(workflow.states.find(state => state.id === record.state)?.label ?? record.state);
      const href = record => esc(pagePath(appId, block.detailPage, record.id, appPrefix));
      const body = sorted.map(record => {
        const tone = semanticTone(record.state);
        return '<tr><td><a href="' + href(record) + '">' + esc(record.text) + '</a></td><td' +
          (tone ? ' data-tone="' + tone + '"' : '') + '><span class="record-state">' +
          esc(stateLabel(record)) + '</span></td>' +
          fields.map(field => '<td>' + esc(workflowValue(field, record.values?.[field.id], context)) + '</td>').join('') +
          extras(record).map(([, html]) => '<td>' + html + '</td>').join('') + '</tr>';
      }).join('');
      const cards = sorted.map(record => {
        const tone = semanticTone(record.state);
        return '<li' + (tone ? ' data-tone="' + tone + '"' : '') + '><a href="' + href(record) + '">' + esc(record.text) +
          '</a> <span class="record-state">' + esc(stateLabel(record)) + '</span><dl>' + fields.map(field => '<div><dt>' + esc(t(field.label)) +
            '</dt><dd>' + esc(workflowValue(field, record.values?.[field.id], context)) + '</dd></div>').join('') +
          extras(record).map(([label, html]) => '<div><dt>' + esc(label) + '</dt><dd>' + html + '</dd></div>').join('') +
          '</dl></li>';
      }).join('');
      return '<section><h2>' + esc(heading) + '</h2><div class="entity-table workflow-register-table"><table><caption>' +
        esc(msg('workflow.register.newestFirst', { heading })) + '</caption><thead><tr><th scope="col">' +
        esc(msg('workflow.register.request')) + '</th><th scope="col">' + esc(msg('workflow.register.status')) + '</th>' +
        fields.map(field => '<th scope="col">' + esc(t(field.label)) + '</th>').join('') +
        headers + '</tr></thead><tbody>' + body + '</tbody></table></div><ul class="workflow-register-cards">' + cards + '</ul></section>';
    }
    const rows = saved.map(record =>
      '<li><a href="' + esc(pagePath(appId, block.detailPage, record.id, appPrefix)) + '">' + esc(record.text) + '</a></li>'
    );
    return '<section><h2>' + esc(heading) + '</h2>' +
      (rows.length ? '<ul class="records-list">' + rows.join('') + '</ul>' : '<p class="empty-state">' + esc(msg('workflow.noRecords')) + '</p>') + '</section>';
  }
};

function renderHistory(record, workflow, { t, msg, dateLabel }) {
  if (!workflow?.decisionActions && !workflow?.assignment && !record.history?.length) return '';
  const entries = [...(record.history ?? [])].reverse().map(step => {
    const state = key => t(workflow.states.find(entry => entry.id === key)?.label ?? key);
    const label = stepLabel(step, t, msg);
    const states = step.assignment ?
      (step.assignment.fromLabel ?? msg(step.assignment.fromId ? 'entity.unavailableRecord' : 'entity.unassigned')) + ' → ' + step.assignment.toLabel :
      (step.from ? state(step.from) + ' → ' : '') + state(step.to);
    return '<li><div><strong>' + esc(label) + '</strong> <span>' + esc(states) +
      '</span></div><p><time datetime="' + esc(step.at) + '">' + esc(dateLabel(Date.parse(step.at))) + '</time>' +
      (step.actorId ? ' · ' + esc(step.actorId) : '') + '</p>' +
      (step.reason ? '<p class="workflow-history-reason">' + esc(step.reason) + '</p>' : '') + '</li>';
  }).join('');
  return '<div class="workflow-history"><h3>' + esc(msg(workflow?.assignment ? 'workflow.history.workHistory' : 'workflow.history.decisionHistory')) + '</h3>' +
    (entries ? '<ol>' + entries + '</ol>' : '<p>' + esc(msg('workflow.history.noRecordHistory')) + '</p>') +
    (record.historyTruncated ? '<p>' + esc(msg('workflow.history.earlierHidden')) + '</p>' : '') + '</div>';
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
    const { t, msg, dateLabel } = locale;
    const workflow = workflowDefinition?.(recordSource);
    const history = renderHistory(record, workflow, locale);
    if (block.columns && workflow) {
      const state = workflow.states.find(entry => entry.id === record.state)?.label ?? record.state;
      const tone = semanticTone(record.state);
      const facts = selectFields(block, workflow).map(field => {
        const textValue = workflowValue(field, record.values?.[field.id], context);
        const valueTone = semanticTone(record.values?.[field.id]) || semanticTone(textValue);
        return '<div' + (valueTone ? ' data-tone="' + valueTone + '"' : '') + '><dt>' + esc(t(field.label)) + '</dt><dd>' +
          esc(textValue) + '</dd></div>';
      }).join('');
      const deadline = workflow.deadline ?
        '<div><dt>' + esc(msg('workflow.due')) + '</dt><dd>' + deadlineMarkup(workflow, record, context) + '</dd></div>' : '';
      const stamp = !record.history?.length && workflow.access && record.lastDecision ?
        '<p>' + esc(msg('workflow.record.lastDecision')) + ' <strong>' + esc(record.lastDecision.actorId) + '</strong> · <time datetime="' +
          esc(record.lastDecision.at) + '">' + esc(dateLabel(Date.parse(record.lastDecision.at))) + '</time></p>' : '';
      return '<section><p class="record-status-pill"' + (tone ? ' data-tone="' + tone + '"' : '') + '>' + esc(msg('workflow.record.status')) + ': ' + esc(t(state)) + '</p><h2>' + esc(record.text) +
        '</h2><dl class="record-facts">' + facts + deadline + '</dl>' + stamp + history + '</section>';
    }
    return '<section><h2>' + esc(t(block.heading)) + '</h2><p>' + esc(record.text) + '</p><p>' + esc(msg('workflow.record.status')) + ': ' +
      esc(record.state) + '</p>' + history + '</section>';
  }
};
