import { pagePath } from '../application.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

export const operationsOverview = {
  validate(block, at) {
    shape(block, ['type', 'eyebrow', 'heading', 'body', 'source', 'links', 'metrics'], at);
    text(block.eyebrow, at + '.eyebrow'); text(block.heading, at + '.heading');
    text(block.body, at + '.body', 1000); id(block.source, at + '.source');
    list(block.links, at + '.links'); list(block.metrics, at + '.metrics');
    if (block.links.length > 3 || block.metrics.length > 6) fail(at + ': too many links or metrics');
    for (const link of block.links) {
      shape(link, ['page', 'label'], at + '.link');
      id(link.page, at + '.link.page'); text(link.label, at + '.link.label');
    }
    for (const metric of block.metrics) {
      shape(metric, ['label', 'states', 'sum', 'currency'], at + '.metric');
      text(metric.label, at + '.metric.label');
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
  validateLinks(block, { workflows, pages, at }) {
    const source = workflows.get(block.source);
    if (!source) fail(at + ': overview requires a declared workflow');
    for (const link of block.links) {
      const page = pages.get(link.page);
      if (!page || page.recordSource) fail(at + ': overview link requires a regular app page');
    }
    for (const metric of block.metrics) {
      if ((metric.states ?? []).some(state => !source.states.some(entry => entry.id === state))) fail(at + ': unknown metric state');
      if (metric.sum && !source.numberFields?.some(field => field.id === metric.sum)) fail(at + ': sum requires a workflow number field');
    }
  },
  render(block, { appId, readRecords, locale }) {
    const { lang, t, number } = locale;
    const rows = readRecords(block.source);
    const metrics = block.metrics.map(metric => {
      const relevant = metric.states ? rows.filter(row => metric.states.includes(row.state)) : rows;
      const sum = metric.sum ? relevant.reduce((total, row) =>
        total + (Number.isFinite(row.values?.[metric.sum]) ? row.values[metric.sum] : 0), 0) : relevant.length;
      const value = metric.currency ? new Intl.NumberFormat(lang, { style: 'currency', currency: metric.currency }).format(sum) : number(sum);
      return '<div><dt>' + esc(t(metric.label)) + '</dt><dd>' + esc(value) + '</dd></div>';
    }).join('');
    const links = block.links.map(link => '<a href="' + esc(pagePath(appId, link.page)) + '">' + esc(t(link.label)) + '</a>').join('');
    return '<div class="ops-overview"><header class="ops-hero"><p class="ops-eyebrow">' + esc(t(block.eyebrow)) + '</p><h2>' +
      esc(t(block.heading)) + '</h2><p>' + esc(t(block.body)) + '</p><div class="ops-actions">' + links +
      '</div></header><dl class="ops-metrics">' + metrics + '</dl></div>';
  }
};
