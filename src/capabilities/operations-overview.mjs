import { projectEntityValues } from '../entity-calculation.mjs';
import { pagePath, walkBlocks } from '../application.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { maxQueueStatusGroup, workflowMetricQuery } from './workflow.mjs';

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
      shape(metric, workflow ? ['label', 'states', 'sum', 'currency', 'queue'] : ['label', 'where'], at + '.metric');
      if (Object.hasOwn(metric, 'where')) {
        shape(metric.where, ['field', 'presence'], at + '.metric.where');
        id(metric.where.field, at + '.metric.where.field');
        if (!['missing', 'present'].includes(metric.where.presence)) fail(at + ': metric presence must be missing or present');
      }
      text(metric.label, at + '.metric.label');
      if (Object.hasOwn(metric, 'states')) {
        list(metric.states, at + '.metric.states');
        for (const state of metric.states) id(state, at + '.metric.state');
        if (new Set(metric.states).size !== metric.states.length) fail(at + ': duplicate metric state');
      }
      if (Object.hasOwn(metric, 'queue')) {
        id(metric.queue, at + '.metric.queue');
        if ((metric.states?.length ?? 0) > maxQueueStatusGroup) fail(at + ': linked metric supports at most ' + maxQueueStatusGroup + ' states');
      }
      if (Object.hasOwn(metric, 'sum')) id(metric.sum, at + '.metric.sum');
      if (Object.hasOwn(metric, 'currency') && (!metric.sum || !['USD', 'EUR', 'GBP'].includes(metric.currency))) {
        fail(at + ': currency requires a sum and must be USD, EUR or GBP');
      }
    }
  },
  validateLinks(block, { workflows, entities, pages, registry, at }) {
    const source = block.source ? workflows.get(block.source) : entities.get(block.entitySource);
    if (!source) fail(at + ': overview requires a declared workflow or entity');
    for (const [index, link] of block.links.entries()) {
      const page = pages.get(link.page);
      if (!page || page.recordSource) fail(at + ': overview link requires a regular app page',
        { path: at + '.links[' + index + '].page', code: 'page-reference' });
    }
    for (const [index, metric] of block.metrics.entries()) {
      if (metric.queue) {
        const page = pages.get(metric.queue);
        const matchingQueue = page && !page.recordSource && source.queueFilters &&
          Array.from(walkBlocks(page.blocks, registry), ({ block }) => block).includes(source);
        if (!matchingQueue) fail(at + ': metric queue must contain its source workflow with filters enabled',
          { path: at + '.metrics[' + index + '].queue', code: 'page-reference' });
      }
      if (metric.where && !source.fields?.some(field => field.id === metric.where.field)) fail(at + ': metric requires a declared entity field');
      if ((metric.states ?? []).some(state => !source.states.some(entry => entry.id === state))) fail(at + ': unknown metric state');
      if (metric.sum && !source.numberFields?.some(field => field.id === metric.sum)) fail(at + ': sum requires a workflow number field');
    }
  },
  render(block, { appId, appPrefix, readRecords, readEntity, entities, locale, workflowDefinition }) {
    const { lang, t, number } = locale;
    const rows = block.source ? readRecords(block.source) : readEntity(block.entitySource);
    const project = block.entitySource && block.metrics.some(metric => metric.where)
      ? projectEntityValues(entities.get(block.entitySource)) : null;
    const projected = project ? rows.map(({ values }) => project(values)) : null;
    const metrics = block.metrics.map(metric => {
      const relevant = metric.states ? rows.filter(row => metric.states.includes(row.state)) :
        metric.where ? rows.filter((_, index) => Object.hasOwn(projected[index], metric.where.field) === (metric.where.presence === 'present')) : rows;
      const sum = metric.sum ? relevant.reduce((total, row) =>
        total + (Number.isFinite(row.values?.[metric.sum]) ? row.values[metric.sum] : 0), 0) : relevant.length;
      const value = metric.currency ? new Intl.NumberFormat(lang, { style: 'currency', currency: metric.currency }).format(sum) : number(sum);
      const target = metric.queue ? pagePath(appId, metric.queue, undefined, appPrefix) +
        workflowMetricQuery(workflowDefinition(block.source), metric.states) : '';
      const link = target ? '<dd class="ops-metric-link"><a href="' + esc(target) + '" aria-label="' +
        esc(t('View records', 'dashboard.viewRecords') + ': ' + t(metric.label)) + '">' + esc(t('View records', 'dashboard.viewRecords')) + ' <span aria-hidden="true">→</span></a></dd>' : '';
      return '<div><dt>' + esc(t(metric.label)) + '</dt><dd>' + esc(value) + '</dd>' + link + '</div>';
    }).join('');
    const links = block.links.map(link => '<a href="' + esc(pagePath(appId, link.page, undefined, appPrefix)) + '">' + esc(t(link.label)) + '</a>').join('');
    return '<div class="ops-overview"><header class="ops-hero"><p class="ops-eyebrow">' + esc(t(block.eyebrow)) + '</p><h2>' +
      esc(t(block.heading)) + '</h2><p>' + esc(t(block.body)) + '</p><div class="ops-actions">' + links +
      '</div></header><dl class="ops-metrics">' + metrics + '</dl></div>';
  }
};
