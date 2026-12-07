import { isCalculated, projectEntityValues } from '../entity-calculation.mjs';
import { pagePath } from '../application.mjs';
import { createEntityOperations, entityRevision, entityRevisionField, listEntityRecords, missingReference } from '../entity-operations.mjs';
import { defaultPresentation } from '../presentation.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { entityDisplayText, entityDisplayValue, recordLabel, renderEntityFields } from './entity-form.mjs';

const searchTypes = new Set(['text', 'number', 'boolean', 'date', 'time']);
const openReference = '__unassigned';
const optionalLists = ['search', 'filters', 'sort'];
function keyList(value, at) {
  list(value, at);
  for (const key of value) id(key, at);
  if (new Set(value).size !== value.length) fail(at + ': duplicate field');
}
const selected = (left, right) => left === right ? ' selected' : '';
const queryKey = (block, key) => block.id + '.' + key;
export function entityListReturnQuery(block, query) {
  const keys = [block.search ? 'q' : null, ...((block.filters ?? []).map(field => 'filter-' + field)),
    ...(block.sort ? ['sort', 'order'] : []), ...(block.availability ? ['availability'] : []), 'page'].filter(Boolean);
  const result = new URLSearchParams();
  for (const key of keys) {
    const name = queryKey(block, key);
    const value = query.get(name);
    if (value && value.length <= 100) result.set(name, value);
  }
  return result.size ? '?' + result.toString() : '';
}


function recordLink(row) {
  return '<a href="' + esc(row.href) + '"' + (row.selected ? ' aria-current="true"' : '') +
    ' aria-label="' + esc(row.linkLabel) + '">' + (row.selected ? 'Selected' : 'View') + '</a>';
}
function defaultTable({ caption, headers, rows }, { renderRecordLink }) {
  return '<table><caption>' + esc(caption) + '</caption><thead><tr>' +
    headers.map(label => '<th scope="col">' + esc(label) + '</th>').join('') +
    '<th scope="col">Details</th></tr></thead><tbody>' +
    rows.map(row => '<tr' + (row.selected ? ' data-selected' : '') + '>' +
      row.cells.map(value => '<td>' + esc(value) + '</td>').join('') +
      '<td>' + renderRecordLink(row) + '</td></tr>').join('') + '</tbody></table>';
}
const tableHelpers = Object.freeze({ escape: esc, renderRecordLink: recordLink });

export const entityListCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'description', 'entity', 'columns', 'search', 'filters', 'sort', 'pageSize', 'editable', 'selection', 'presentation', 'availability', 'compactFilters', 'moneyTotals', 'calculatedTotals'], at);
    text(block.heading, at + '.heading');
    if (block.description !== undefined) text(block.description, at + '.description', 500);
    id(block.entity, at + '.entity');
    keyList(block.columns, at + '.columns');
    for (const key of optionalLists) if (Object.hasOwn(block, key)) keyList(block[key], at + '.' + key);
    if (block.pageSize !== undefined && (!Number.isInteger(block.pageSize) || block.pageSize < 1 || block.pageSize > 100)) {
      fail(at + ': pageSize must be an integer from 1 to 100');
    }
    for (const key of ['moneyTotals', 'calculatedTotals']) {
      if (!Object.hasOwn(block, key)) continue;
      keyList(block[key], at + '.' + key);
      if (block[key].length > 12) fail(at + '.' + key + ': at most 12 totals');
    }
    if (Object.hasOwn(block, 'selection')) {
      id(block.selection, at + '.selection');
      if (block.editable) fail(at + ': a selection-bound list delegates details and cannot edit');
    }
    if (Object.hasOwn(block, 'presentation') && block.presentation !== 'adaptive') fail(at + ': unsupported list presentation');
    if (block.compactFilters !== undefined && typeof block.compactFilters !== 'boolean') fail(at + ': compactFilters must be true or false');
    if (block.presentation === 'adaptive' && block.editable) fail(at + ': adaptive lists cannot edit');
    if (Object.hasOwn(block, 'availability')) {
      const config = block.availability;
      shape(config, ['source', 'label', 'ready', 'held'], at + '.availability');
      id(config.source, at + '.availability.source');
      for (const key of ['label', 'ready', 'held']) text(config[key], at + '.availability.' + key);
    }
    if (block.editable !== undefined && typeof block.editable !== 'boolean') fail(at + ': editable must be true or false');
  },
  validateLinks(block, { entities, selections, workflows, at }) {
    const entity = entities.get(block.entity);
    if (!entity) fail(at + ': entity must be declared in this app');
    if (block.selection && selections.get(block.selection)?.entity !== block.entity) {
      fail(at + ': list must bind a selection for the same entity on this page');
    }
    if (block.availability) {
      const workflow = workflows.get(block.availability.source);
      const ref = workflow?.referenceFields?.find(field => field.id === workflow.exclusiveActive?.field);
      if (ref?.target !== block.entity) fail(at + ': availability requires a workflow with exclusiveActive for the same entity');
    }
    const fields = new Map(entity.fields.map(field => [field.id, field]));
    for (const key of ['columns', ...optionalLists]) {
      for (const column of block[key] ?? []) {
        const field = fields.get(column);
        if (!field || (key !== 'columns' && !searchTypes.has(field.type) && !(key === 'filters' && field.type === 'reference') &&
          !(key === 'sort' && field.type === 'money'))) {
          fail(at + '.' + key + ': unknown or unsupported field ' + column);
        }
      }
    }
    for (const key of block.calculatedTotals ?? []) {
      if (!block.columns.includes(key) || !isCalculated(fields.get(key))) {
        fail(at + '.calculatedTotals: use a displayed calculated column');
      }
    }
    for (const key of block.moneyTotals ?? []) {
      if (!block.columns.includes(key) || fields.get(key)?.type !== 'money') {
        fail(at + '.moneyTotals: use a displayed money column');
      }
    }
  },
  render(block, context) {
    const { appId, appPrefix = '', pageId, query = new URLSearchParams(), entities } = context;
    const entity = entities.get(block.entity);
    const fields = new Map(entity.fields.map(field => [field.id, field]));
    const columns = block.columns.map(key => fields.get(key));
    const name = key => queryKey(block, key);
    const current = key => query.get(name(key)) ?? '';
    const limit = (key, size) => current(key).trim().slice(0, size);
    const term = block.search ? limit('q', 100) : '';
    const sort = (block.sort ?? []).includes(current('sort')) ? current('sort') : '';
    const descending = !!sort && current('order') === 'desc';
    const filters = new Map();
    for (const key of block.filters ?? []) {
      const value = limit('filter-' + key, 100);
      const field = fields.get(key);
      if (value) filters.set(key, field.type === 'reference' && !field.required && value === openReference ? missingReference : value);
    }
    const rawPage = current('page');
    const page = /^\d{1,7}$/.test(rawPage) ? Number(rawPage) : 1;
    const status = block.availability;
    const active = new Set();
    if (status) {
      const policy = context.workflowDefinition(status.source).exclusiveActive;
      for (const record of context.readRecords(status.source)) {
        if (policy.states.includes(record.state)) active.add(record.values?.[policy.field]);
      }
    }
    const state = row => active.has(row.id) ? 'held' : 'ready';
    const availability = status && ['held', 'ready'].includes(current('availability')) ? current('availability') : '';
    const project = projectEntityValues(entity);
    const rows = context.readEntity(entity.id).filter(row => !availability || state(row) === availability)
      .map(row => ({ ...row, values: project(row.values) }));

    const results = listEntityRecords(rows, {
      search: { term, fields: block.search ?? [] }, filters, sort, sortField: fields.get(sort), descending, page,
      pageSize: block.pageSize ?? 20, moneyFields: (block.moneyTotals ?? []).map(key => fields.get(key)),
      calculatedFields: (block.calculatedTotals ?? []).map(key => fields.get(key))
    });
    const totals = results.moneyTotals.length ? '<dl class="entity-money-totals" aria-label="Totals across all matching records">' +
      results.moneyTotals.map(({ field, status, value }) => '<dt>' + esc(field.label) + ' total</dt><dd>' +
        (status === 'ok' ? esc(field.currency + ' ' + value) : status === 'empty' ? 'No amounts' : 'Total unavailable') +
        '</dd>').join('') + '</dl>' : '';
    const calculatedTotals = results.calculatedTotals.length ? '<dl class="entity-money-totals" aria-label="Calculated totals across all matching records">' +
      results.calculatedTotals.map(({ field, status, value, included, excluded }) => '<dt>' + esc(field.label) + ' total</dt><dd>' +
        (status === 'ok' ? esc(value) + (excluded ? ' (' + included + ' of ' + (included + excluded) + ' records)' : '') :
          status === 'empty' ? 'No calculated values' : 'Total unavailable') + '</dd>').join('') + '</dl>' : '';
    const route = pagePath(appId, pageId, undefined, appPrefix);
    const hrefFor = overrides => {
      const params = new URLSearchParams(query);
      for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined || value === '') params.delete(name(key));
        else params.set(name(key), String(value));
      }
      return route + (params.size ? '?' + params.toString() : '');
    };
    const link = overrides => esc(hrefFor(overrides));
    const search = block.search ? '<label>Search <input name="' + name('q') + '" value="' + esc(term) + '" maxlength="100"></label>' : '';
    const selectors = [
      ...(block.filters ?? []).map(key => {
        const field = fields.get(key);
        const setting = filters.get(key);
        const value = setting === missingReference ? openReference : setting ?? '';
        const label = 'Filter by ' + esc(field.label);
        if (field.type === 'reference') {
          const choices = context.readEntity(field.target).map(row =>
            '<option value="' + esc(row.id) + '"' + selected(value, row.id) + '>' +
            esc(recordLabel(row, entities.get(field.target))) + '</option>').join('');
          return '<label>' + label + '<select name="' + name('filter-' + key) + '"><option value="">All</option>' +
            (field.required ? '' : '<option value="' + openReference + '"' + selected(value, openReference) + '>Unassigned</option>') +
            choices + '</select></label>';
        }
        if (field.type === 'boolean') {
          return '<label>' + label + '<select name="' + name('filter-' + key) + '"><option value="">All</option>' +
            '<option value="true"' + selected(value, 'true') + '>Yes</option><option value="false"' +
            selected(value, 'false') + '>No</option></select></label>';
        }
        return '<label>' + label + '<input name="' + name('filter-' + key) + '" value="' + esc(value) + '" maxlength="100"></label>';
      }),
      status ? '<label>Filter by ' + esc(status.label) + '<select name="' + name('availability') + '"><option value="">All</option>' +
        ['ready', 'held'].map(key => '<option value="' + key + '"' + selected(availability, key) + '>' + esc(status[key]) + '</option>').join('') +
        '</select></label>' : '',
      block.sort ? '<label>Sort by <select name="' + name('sort') + '"><option value="">As entered</option>' +
        block.sort.map(key => '<option value="' + key + '"' + selected(sort, key) + '>' + esc(fields.get(key).label) + '</option>').join('') +
        '</select></label><label>Order <select name="' + name('order') + '"><option value="asc">Ascending</option>' +
        '<option value="desc"' + selected(descending, true) + '>Descending</option></select></label>' : ''
    ].join('');
    const selectedId = block.selection ? context.pageState.read(block.selection).id : null;
    const visibleRows = results.rows.map(row => Object.freeze({
      selected: row.id === selectedId,
      cells: Object.freeze([...columns.map(field => entityDisplayText(field, row.values[field.id], context)),
        ...(status ? [status[state(row)]] : [])]),
      href: block.selection ? context.pageState.href(block.selection, row.id) : hrefFor({ record: row.id }),
      linkLabel: 'View record ' + (row.values[columns[0].id] ?? row.id)
    }));
    const headers = [...columns.map(field => field.label), ...(status ? [status.label] : [])];
    const table = visibleRows.length ? (context.presentation ?? defaultPresentation).render('entityTableV1', defaultTable,
      Object.freeze({ caption: block.heading, headers: Object.freeze(headers),
        rows: Object.freeze(visibleRows) }), tableHelpers) : '';
    const mobile = visibleRows.length ?
      '<ul class="entity-mobile-cards" aria-label="' + esc(block.heading) + '">' + visibleRows.map(row =>
        '<li' + (row.selected ? ' data-selected' : '') + '><dl>' + headers.map((label, i) =>
          '<dt>' + esc(label) + '</dt><dd>' + esc(row.cells[i]) + '</dd>').join('') +
        '</dl>' + recordLink(row) + '</li>').join('') + '</ul>' : '';
    const issue = context.formIssue?.blockId === block.id ? context.formIssue : undefined;
    const requestedRecord = issue?.recordId ?? limit('record', 60);
    const found = !block.selection && requestedRecord ? createEntityOperations(context).lookup(entity.id, requestedRecord) : null;
    const foundValues = found && project(found.values);
    const attempted = issue?.error.attemptedValues;
    const display = (field, value) => entityDisplayValue(field, value, context) || 'Not set';
    const differences = found && attempted ? entity.fields.filter(field => !isCalculated(field) && found.values[field.id] !== attempted[field.id])
      .map(field => '<li><strong>' + esc(field.label) + '</strong><dl><dt>Current</dt><dd>' +
        display(field, found.values[field.id]) + '</dd><dt>Not saved</dt><dd>' + display(field, attempted[field.id]) + '</dd></dl></li>').join('') : '';
    const conflict = issue ? '<div class="entity-conflict"><p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' +
      esc(issue.error.message) + '</p><p>Your changes were not saved. The editor below shows the current values.</p>' +
      (differences ? '<ul>' + differences + '</ul>' : '') + '</div>' : '';
    const detail = found ? '<section class="entity-detail"><h3>Record details</h3>' + conflict + '<a href="' + link({ record: '' }) +
      '">Close details</a><dl>' + entity.fields.map(field => '<dt>' + esc(field.label) + '</dt><dd>' +
      entityDisplayValue(field, foundValues[field.id], context) + '</dd>').join('') +
      (status ? '<dt>' + esc(status.label) + '</dt><dd>' + esc(status[state(found)]) + '</dd>' : '') + '</dl>' +
      (block.editable ? '<form method="post" action="' + appPrefix + '/' + appId + '/' + block.id + '/' + esc(found.id) + esc(entityListReturnQuery(block, query)) + '">' +
        '<input type="hidden" name="' + entityRevisionField + '" value="' + entityRevision(found) + '">' +
        renderEntityFields(entity, context, found.values) + '<button type="submit">Save record</button></form>' : '') + '</section>' :
      !block.selection && current('record') ? '<p>That record was not found.</p>' : '';
    const pager = '<nav class="entity-pager" aria-label="' + esc(block.heading) + ' pagination">' +
      (results.current > 1 ? '<a href="' + link({ page: results.current - 1 }) + '">Previous page</a>' : '') +
      '<span>Page ' + results.current + ' of ' + results.pages + '</span>' +
      (results.current < results.pages ? '<a href="' + link({ page: results.current + 1 }) + '">Next page</a>' : '') + '</nav>';
    // A GET form resets only this list's controls while preserving query state for other blocks.
    const retained = [...query].filter(([key]) => !key.startsWith(block.id + '.'))
      .map(([key, value]) => '<input type="hidden" name="' + esc(key) + '" value="' + esc(value) + '">').join('');
    const apply = '<button type="submit">Apply</button>';
    let controls = search + selectors + apply;
    if (block.compactFilters && selectors) {
      const applied = filters.size + Number(Boolean(availability)) + Number(Boolean(sort));
      const summary = (block.sort ? 'Filters &amp; sort' : 'Filters') + (applied ? ' · ' + applied + ' active' : '');
      const clear = Object.fromEntries((block.filters ?? []).map(key => ['filter-' + key, '']));
      const reset = applied ? '<a href="' + link({ ...clear, availability: '', sort: '', order: '', page: '', record: '' }) +
        '">' + (block.sort ? 'Clear filters and sort' : 'Clear filters') + '</a>' : '';
      controls = '<div class="entity-primary-controls">' + search + apply + '</div>' +
        '<div class="entity-secondary-controls"><details><summary>' + summary + '</summary>' +
        '<div class="entity-secondary-grid">' + selectors + '<button type="submit">Apply filters</button></div></details>' + reset + '</div>';
    }
    return '<section><h2>' + esc(block.heading) + '</h2>' +
      (block.description ? '<p>' + esc(block.description) + '</p>' : '') + (search || selectors ?
      '<form class="entity-controls' + (block.compactFilters && selectors ? ' entity-controls-compact' : '') +
      '" method="get" action="' + esc(route) + '">' + retained + controls + '</form>' : '') +
      '<p>' + results.total + ' matching ' + (results.total === 1 ? 'record' : 'records') + '</p>' +
      totals + calculatedTotals + (table ? '<div class="entity-table entity-adaptive-table">' + table + '</div>' : '<p class="empty-state">No records match.</p>') +
      mobile + pager + detail + '</section>';
  },
  action(block, context) {
    if (!block.editable || context.segments.length !== 1) return { status: 404, message: 'Route not found.' };
    const result = createEntityOperations(context).update(block.entity, context.segments[0], context.data);
    return result.status ? result : undefined;
  }
};
