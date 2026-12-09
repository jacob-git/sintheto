import { pagePath, walkBlocks } from '../application.mjs';
import { computeEntityValues, formatCurrency, sumCurrency } from '../data-semantics.mjs';
import { allEntityFields } from '../entities.mjs';
import { esc } from '../render.mjs';
import { semanticTone } from '../ui-design.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { deadlineStatus } from '../workflow-deadline.mjs';

function metricTone(metric) {
  if (metric.where?.presence === 'missing') return 'warning';
  if (metric.where?.presence === 'present') return 'success';
  if (!metric.states?.length) return '';
  const tones = metric.states.map(semanticTone);
  if (tones.some(tone => !tone)) return '';
  return new Set(tones).size === 1 ? tones[0] : '';
}

function breakdownMarkup(block, rows, context) {
  if (!rows.length) return '';
  const { workflowDefinition, locale: { t, msg, number } } = context;
  let segments = [];
  if (block.source) {
    const states = workflowDefinition?.(block.source)?.states ?? [];
    segments = states.map(state => ({
      label: t(state.label),
      count: rows.filter(row => row.state === state.id).length,
      tone: semanticTone(state.id)
    })).filter(item => item.count > 0);
  } else if (block.entitySource) {
    const whereField = block.metrics.find(m => m.where)?.where?.field;
    if (whereField) {
      segments = block.metrics.filter(m => m.where?.field === whereField).map(m => ({
        label: t(m.label),
        count: rows.filter(row => Object.hasOwn(row.values, whereField) === (m.where.presence === 'present')).length,
        tone: m.where.presence === 'missing' ? 'warning' : 'success'
      })).filter(item => item.count > 0);
    }
  }
  const total = segments.reduce((sum, item) => sum + item.count, 0);
  if (!segments.length || !total) return '';
  const title = msg('overview.statusMix');
  const bars = segments.map(item =>
    '<span class="ops-bar-segment"' + (item.tone ? ' data-tone="' + item.tone + '"' : '') +
    ' style="flex:' + item.count + ' 1 0%" title="' + esc(item.label + ': ' + number(item.count)) + '"></span>'
  ).join('');
  const legend = segments.map(item => {
    const pct = Math.round((item.count / total) * 100);
    return '<li' + (item.tone ? ' data-tone="' + item.tone + '"' : '') + '>' +
      '<span class="ops-legend-meta"><span class="ops-legend-dot" aria-hidden="true"></span>' +
      '<span class="ops-legend-label">' + esc(item.label) + '</span></span>' +
      '<span class="ops-legend-track" aria-hidden="true"><span class="ops-legend-fill" style="width:' + pct + '%"></span></span>' +
      '<span class="ops-legend-nums"><strong class="ops-legend-count">' + esc(number(item.count)) + '</strong>' +
      '<span class="ops-legend-pct">' + esc(number(pct)) + '%</span></span></li>';
  }).join('');
  return '<div class="ops-breakdown" role="region" aria-label="' + esc(title) + '">' +
    '<div class="ops-breakdown-head"><span class="ops-breakdown-title">' + esc(title) + '</span>' +
    '<span class="ops-breakdown-total">' + esc(msg('overview.totalCount', { count: number(total) })) + '</span></div>' +
    '<div class="ops-breakdown-bar" aria-hidden="true">' + bars + '</div>' +
    '<ul class="ops-breakdown-legend">' + legend + '</ul></div>';
}

function categoryBreakdownMarkup(block, rows, context) {
  if (!block.source || !rows.length) return '';
  const { workflowDefinition, locale: { lang, t, msg, number } } = context;
  const workflow = workflowDefinition?.(block.source);
  const categorical = workflow?.textFields?.find(field => Array.isArray(field.choices) && field.choices.length > 1 && field.choices.length <= 8);
  if (!categorical) return '';
  const sumMetric = block.metrics.find(metric => metric.sum && metric.currency);
  const items = categorical.choices.map(choice => {
    const matching = rows.filter(row => row.values?.[categorical.id] === choice);
    const amount = sumMetric ? sumCurrency(matching.map(row => row.values?.[sumMetric.sum]), sumMetric.currency) : matching.length;
    return { choice, label: t(choice), count: matching.length, amount };
  }).filter(item => item.count > 0).sort((a, b) => b.amount - a.amount);
  const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);
  if (!items.length || !totalAmount) return '';
  const title = msg('overview.byField', { field: t(categorical.label) });
  const listMarkup = items.map(item => {
    const pct = Math.max(2, Math.round((item.amount / totalAmount) * 100));
    const displayValue = sumMetric ? formatCurrency(item.amount, sumMetric.currency, lang) : number(item.count);
    return '<li><span class="ops-cat-label">' + esc(item.label) + '</span>' +
      '<span class="ops-legend-track" aria-hidden="true"><span class="ops-legend-fill" style="width:' + pct + '%"></span></span>' +
      '<span class="ops-cat-nums"><strong>' + esc(displayValue) + '</strong><span>' + esc(number(item.count)) + '</span></span></li>';
  }).join('');
  return '<div class="ops-breakdown ops-category-breakdown" role="region" aria-label="' + esc(title) + '">' +
    '<div class="ops-breakdown-head"><span class="ops-breakdown-title">' + esc(title) + '</span>' +
    '<span class="ops-breakdown-total">' + esc(sumMetric ? formatCurrency(totalAmount, sumMetric.currency, lang) : msg('overview.totalCount', { count: number(rows.length) })) + '</span></div>' +
    '<ul class="ops-cat-list">' + listMarkup + '</ul></div>';
}

function attentionMarkup(block, rows, context) {
  if (!block.source || !rows.length) return '';
  const { appId, appPrefix, renderedAt = Date.now(), workflowDefinition, locale: { lang, t, msg } } = context;
  const workflow = workflowDefinition?.(block.source);
  if (!workflow) return '';
  const activeIds = workflow.queuePriority?.length
    ? workflow.queuePriority
    : workflow.states.filter(state => state.next?.length).map(state => state.id);
  const activeSet = new Set(activeIds);
  const activeRows = rows.filter(row => activeSet.has(row.state));
  if (!activeRows.length) return '';

  const queueMetric = block.metrics.find(metric => metric.page && metric.page !== 'register');
  const queuePageId = queueMetric?.page ?? block.links.find(link => link.page !== 'intake' && link.page !== 'register')?.page;
  const queueHref = queuePageId ? pagePath(appId, queuePageId, undefined, appPrefix) : null;
  const priorityRank = new Map(activeIds.map((state, index) => [state, index]));
  const deadlineRank = row => {
    const status = deadlineStatus(workflow, row, renderedAt);
    return status === 'escalation' ? 0 : status === 'overdue' ? 1 : 2;
  };
  const ordered = activeRows.slice().reverse().sort((a, b) =>
    deadlineRank(a) - deadlineRank(b) || (priorityRank.get(a.state) ?? 99) - (priorityRank.get(b.state) ?? 99)
  );
  const top = ordered.slice(0, 4);
  const currencyMetric = block.metrics.find(metric => metric.sum && metric.currency);
  const statesById = new Map(workflow.states.map(state => [state.id, state]));
  const firstText = workflow.textFields?.[0];
  const itemMarkup = top.map(row => {
    const state = statesById.get(row.state);
    const tone = semanticTone(row.state);
    const dlStatus = deadlineStatus(workflow, row, renderedAt);
    const metaParts = [];
    if (firstText && row.values?.[firstText.id]) metaParts.push(t(String(row.values[firstText.id])));
    if (dlStatus === 'overdue' || dlStatus === 'escalation') {
      metaParts.push(msg(dlStatus === 'escalation' ? 'workflow.needsEscalation' : 'workflow.overdue'));
    }
    const href = workflow.detailPage
      ? pagePath(appId, workflow.detailPage, row.id, appPrefix)
      : queueHref ? queueHref + '#workflow-' + encodeURIComponent(workflow.id + '.' + row.id) : null;
    const titleNode = href
      ? '<a class="ops-attention-title" href="' + esc(href) + '">' + esc(row.text) + '</a>'
      : '<span class="ops-attention-title">' + esc(row.text) + '</span>';
    const rawAmount = currencyMetric ? row.values?.[currencyMetric.sum] : undefined;
    const amountNode = Number.isFinite(rawAmount)
      ? '<span class="ops-attention-amount">' + esc(formatCurrency(rawAmount, currencyMetric.currency, lang)) + '</span>'
      : '';
    return '<li' + (tone ? ' data-tone="' + tone + '"' : '') + '>' +
      '<div class="ops-attention-main">' + titleNode +
      (metaParts.length ? '<span class="ops-attention-meta">' + esc(metaParts.join(' · ')) + '</span>' : '') + '</div>' +
      '<div class="ops-attention-right">' + amountNode +
      '<span class="record-state">' + esc(state ? t(state.label) : row.state) + '</span></div></li>';
  }).join('');

  return '<section class="ops-attention" aria-label="' + esc(msg('overview.needsAttention')) + '">' +
    '<div class="ops-breakdown-head"><span class="ops-breakdown-title">' + esc(msg('overview.needsAttention')) + '</span>' +
    (queueHref ? '<a class="ops-attention-all" href="' + esc(queueHref) + '">' + esc(msg('overview.viewAll')) + '<span aria-hidden="true">&nbsp;→</span></a>' : '') +
    '</div><ul class="ops-attention-list">' + itemMarkup + '</ul></section>';
}

function metricHref(block, metric, context) {
  if (!metric.page) return null;
  const { appId, appPrefix, pageBlocks, registry, workflowDefinition } = context;
  const base = pagePath(appId, metric.page, undefined, appPrefix);
  const blocks = [...walkBlocks(pageBlocks?.(metric.page) ?? [], registry)].map(({ block: view }) => view);
  const params = new URLSearchParams();
  if (block.source) {
    const queue = blocks.find(view => view.type === 'workflow' && view.id === block.source);
    if (queue?.queueFilters) {
      if (metric.states?.length === 1) params.set(block.source + '.state', metric.states[0]);
      else if (!metric.states && queue.queuePriority) params.set(block.source + '.state', '*');
    } else if (metric.states?.length) {
      const board = blocks.find(view => view.type === 'entity-list' && view.availability?.source === block.source);
      const active = workflowDefinition?.(block.source)?.exclusiveActive?.states ?? [];
      if (board && active.length === metric.states.length && active.every(state => metric.states.includes(state))) {
        params.set(board.id + '.availability', 'held');
      }
    }
  } else if (block.entitySource && metric.where?.presence === 'missing') {
    const table = blocks.find(view => view.type === 'entity-list' && view.entity === block.entitySource);
    if (table?.filters?.includes(metric.where.field)) params.set(table.id + '.filter-' + metric.where.field, '__unassigned');
  }
  return base + (params.size ? '?' + params : '');
}

export const operationsOverview = {
  validate(block, at) {
    shape(block, ['type', 'eyebrow', 'heading', 'body', 'source', 'entitySource', 'links', 'metrics'], at);
    text(block.eyebrow, at + '.eyebrow'); text(block.heading, at + '.heading');
    text(block.body, at + '.body', 1000);
    const workflow = Object.hasOwn(block, 'source');
    if (workflow === Object.hasOwn(block, 'entitySource')) fail(at + ': choose exactly one overview source');
    if (workflow) id(block.source, at + '.source');
    else id(block.entitySource, at + '.entitySource');
    list(block.links, at + '.links'); list(block.metrics, at + '.metrics');
    if (block.links.length > 3 || block.metrics.length > 6) fail(at + ': too many links or metrics');
    for (const link of block.links) {
      shape(link, ['page', 'label'], at + '.link');
      id(link.page, at + '.link.page'); text(link.label, at + '.link.label');
    }
    for (const metric of block.metrics) {
      shape(metric, workflow ? ['label', 'states', 'sum', 'currency', 'page'] : ['label', 'where', 'sum', 'currency', 'page'], at + '.metric');
      if (Object.hasOwn(metric, 'where')) {
        shape(metric.where, ['field', 'presence'], at + '.metric.where');
        id(metric.where.field, at + '.metric.where.field');
        if (!['missing', 'present'].includes(metric.where.presence)) fail(at + ': metric presence must be missing or present');
      }
      text(metric.label, at + '.metric.label');
      if (Object.hasOwn(metric, 'page')) id(metric.page, at + '.metric.page');
      if (Object.hasOwn(metric, 'states')) {
        list(metric.states, at + '.metric.states');
        for (const state of metric.states) id(state, at + '.metric.state');
        if (new Set(metric.states).size !== metric.states.length) fail(at + ': duplicate metric state');
      }
      if (Object.hasOwn(metric, 'sum')) id(metric.sum, at + '.metric.sum');
      if (Object.hasOwn(metric, 'currency') && (!metric.sum || !['USD', 'EUR', 'GBP'].includes(metric.currency))) {
        fail(at + ': currency requires a sum and must be USD, EUR or GBP');
      }
    }
  },
  validateLinks(block, { workflows, entities, pages, at }) {
    const source = block.source ? workflows.get(block.source) : entities.get(block.entitySource);
    if (!source) fail(at + ': overview requires a declared workflow or entity');
    for (const [index, link] of block.links.entries()) {
      const page = pages.get(link.page);
      if (!page || page.recordSource) fail(at + ': overview link requires a regular app page',
        { path: at + '.links[' + index + '].page', code: 'page-reference' });
    }
    for (const [index, metric] of block.metrics.entries()) {
      if (metric.page) {
        const target = pages.get(metric.page);
        if (!target || target.recordSource) fail(at + ': metric link requires a regular app page',
          { path: at + '.metrics[' + index + '].page', code: 'page-reference' });
      }
      if (metric.where && !source.fields?.some(field => field.id === metric.where.field)) fail(at + ': metric requires a declared entity field');
      if ((metric.states ?? []).some(state => !source.states.some(entry => entry.id === state))) fail(at + ': unknown metric state');
      if (metric.sum) {
        const numeric = block.source
          ? source.numberFields?.some(field => field.id === metric.sum)
          : allEntityFields(source).some(field => field.id === metric.sum && field.type === 'number');
        if (!numeric) fail(at + (block.source ? ': sum requires a workflow number field' : ': sum requires a numeric or computed numeric entity field'));
      }
    }
  },
  render(block, context) {
    const { appId, appPrefix, readRecords, readEntity, entities, locale } = context;
    const { lang, t, msg, number } = locale;
    const entity = block.entitySource ? entities?.get(block.entitySource) : null;
    const rows = block.source ? readRecords(block.source) :
      readEntity(block.entitySource).filter(row => !row.archivedAt)
        .map(row => entity?.computed?.length ? { ...row, values: computeEntityValues(entity, row) } : row);
    const metrics = block.metrics.map(metric => {
      const relevant = metric.states ? rows.filter(row => metric.states.includes(row.state)) :
        metric.where ? rows.filter(row => Object.hasOwn(row.values, metric.where.field) === (metric.where.presence === 'present')) : rows;
      const sum = metric.sum ? (metric.currency
        ? sumCurrency(relevant.map(row => row.values?.[metric.sum]), metric.currency)
        : relevant.reduce((total, row) => total + (Number.isFinite(row.values?.[metric.sum]) ? row.values[metric.sum] : 0), 0)) : relevant.length;
      const value = metric.currency ? formatCurrency(sum, metric.currency, lang) : number(sum);
      const href = metricHref(block, metric, context);
      const tone = metricTone(metric);
      const toneAttr = tone ? ' data-tone="' + tone + '"' : '';
      const label = t(metric.label);
      if (!href) return '<div' + toneAttr + '><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>';
      const targetTitle = context.pageTitle?.(metric.page);
      const action = targetTitle
        ? msg(href.includes('?') ? 'overview.filterPage' : 'overview.openPage', { page: t(targetTitle) })
        : msg('overview.viewRecords');
      return '<div class="ops-metric-linked"' + toneAttr + '><dt>' + esc(label) + '</dt><dd>' + esc(value) +
        '</dd><dd class="ops-metric-action"><a class="ops-metric-link" href="' + esc(href) +
        '" aria-label="' + esc(label + ': ' + value + ' · ' + action) + '">' + esc(action) +
        '<span aria-hidden="true">&nbsp;→</span></a></dd></div>';
    }).join('');
    const links = block.links.map(link => '<a href="' + esc(pagePath(appId, link.page, undefined, appPrefix)) + '">' + esc(t(link.label)) + '</a>').join('');
    const attention = attentionMarkup(block, rows, context);
    const breakdown = breakdownMarkup(block, rows, context);
    const category = categoryBreakdownMarkup(block, rows, context);
    const sidePanels = [breakdown, category].filter(Boolean).join('');
    const insights = attention && sidePanels
      ? '<div class="ops-insights">' + attention + '<div class="ops-insights-side">' + sidePanels + '</div></div>'
      : (attention + sidePanels);
    return '<div class="ops-overview"><header class="ops-hero"><div class="ops-hero-copy"><p class="ops-eyebrow">' + esc(t(block.eyebrow)) + '</p><h2>' +
      esc(t(block.heading)) + '</h2><p>' + esc(t(block.body)) + '</p></div><div class="ops-actions">' + links +
      '</div></header><dl class="ops-metrics">' + metrics + '</dl>' + insights + '</div>';
  }
};
