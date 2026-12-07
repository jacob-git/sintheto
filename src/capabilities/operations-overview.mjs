import { pagePath, walkBlocks } from '../application.mjs';
import { computeEntityValues, formatCurrency, sumCurrency } from '../data-semantics.mjs';
import { allEntityFields } from '../entities.mjs';
import { esc } from '../render.mjs';
import { semanticTone } from '../ui-design.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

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
      '<span class="ops-legend-dot" aria-hidden="true"></span>' +
      '<span class="ops-legend-label">' + esc(item.label) + '</span>' +
      '<strong class="ops-legend-count">' + esc(number(item.count)) + '</strong>' +
      '<span class="ops-legend-pct">' + esc(number(pct)) + '%</span></li>';
  }).join('');
  return '<div class="ops-breakdown" role="region" aria-label="' + esc(title) + '">' +
    '<div class="ops-breakdown-head"><span class="ops-breakdown-title">' + esc(title) + '</span>' +
    '<span class="ops-breakdown-total">' + esc(msg('overview.totalCount', { count: number(total) })) + '</span></div>' +
    '<div class="ops-breakdown-bar" aria-hidden="true">' + bars + '</div>' +
    '<ul class="ops-breakdown-legend">' + legend + '</ul></div>';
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
    return '<div class="ops-overview"><header class="ops-hero"><p class="ops-eyebrow">' + esc(t(block.eyebrow)) + '</p><h2>' +
      esc(t(block.heading)) + '</h2><p>' + esc(t(block.body)) + '</p><div class="ops-actions">' + links +
      '</div></header><dl class="ops-metrics">' + metrics + '</dl>' + breakdownMarkup(block, rows, context) + '</div>';
  }
};
