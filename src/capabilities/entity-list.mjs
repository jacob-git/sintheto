import { pagePath } from '../application.mjs';
import { computeEntityValues } from '../data-semantics.mjs';
import { allEntityFields } from '../entities.mjs';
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
    ...(block.sort ? ['sort', 'order'] : []), ...(block.availability ? ['availability'] : []),
    ...(block.lifecycle ? ['archived'] : []), 'page'].filter(Boolean);
  const result = new URLSearchParams();
  for (const key of keys) {
    const name = queryKey(block, key);
    const value = query.get(name);
    if (value && value.length <= 100) result.set(name, value);
  }
  return result.size ? '?' + result.toString() : '';
}


function makeRecordLink(selectedLabel, viewLabel) {
  return row => '<a href="' + esc(row.href) + '"' + (row.selected ? ' aria-current="true"' : '') +
    ' aria-label="' + esc(row.linkLabel) + '">' + esc(row.selected ? selectedLabel : viewLabel) + '</a>';
}
function makeDefaultTable(detailsLabel) {
  return ({ caption, headers, rows }, { renderRecordLink }) =>
    '<table><caption>' + esc(caption) + '</caption><thead><tr>' +
    headers.map(label => '<th scope="col">' + esc(label) + '</th>').join('') +
    '<th scope="col">' + esc(detailsLabel) + '</th></tr></thead><tbody>' +
    rows.map(row => '<tr' + (row.selected ? ' data-selected' : '') + '>' +
      row.cells.map(value => '<td>' + esc(value) + '</td>').join('') +
      '<td>' + renderRecordLink(row) + '</td></tr>').join('') + '</tbody></table>';
}

export function validateAvailability(block, at) {
  if (!Object.hasOwn(block, 'availability')) return;
  const config = block.availability;
  shape(config, ['source', 'label', 'ready', 'held'], at + '.availability');
  id(config.source, at + '.availability.source');
  for (const key of ['label', 'ready', 'held']) text(config[key], at + '.availability.' + key);
}

export function validateAvailabilityLink(block, entityId, workflows, at) {
  if (!block.availability) return;
  const workflow = workflows.get(block.availability.source);
  const ref = workflow?.referenceFields?.find(field => field.id === workflow.exclusiveActive?.field);
  if (ref?.target !== entityId) fail(at + ': availability requires a workflow with exclusiveActive for the same entity');
}

export function availabilityActiveIds(status, context) {
  const active = new Set();
  if (!status) return active;
  const policy = context.workflowDefinition(status.source).exclusiveActive;
  for (const record of context.readRecords(status.source)) {
    if (policy.states.includes(record.state)) active.add(record.values?.[policy.field]);
  }
  return active;
}

export const entityListCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'description', 'entity', 'columns', 'search', 'filters', 'sort', 'pageSize', 'editable', 'selection', 'presentation', 'availability', 'compactFilters', 'lifecycle', 'portability'], at);
    text(block.heading, at + '.heading');
    if (block.description !== undefined) text(block.description, at + '.description', 500);
    id(block.entity, at + '.entity');
    keyList(block.columns, at + '.columns');
    for (const key of optionalLists) if (Object.hasOwn(block, key)) keyList(block[key], at + '.' + key);
    if (block.pageSize !== undefined && (!Number.isInteger(block.pageSize) || block.pageSize < 1 || block.pageSize > 100)) {
      fail(at + ': pageSize must be an integer from 1 to 100');
    }
    if (Object.hasOwn(block, 'selection')) {
      id(block.selection, at + '.selection');
      if (block.editable) fail(at + ': a selection-bound list delegates details and cannot edit');
    }
    if (Object.hasOwn(block, 'presentation') && block.presentation !== 'adaptive') fail(at + ': unsupported list presentation');
    if (block.compactFilters !== undefined && typeof block.compactFilters !== 'boolean') fail(at + ': compactFilters must be true or false');
    if (block.presentation === 'adaptive' && block.editable) fail(at + ': adaptive lists cannot edit');
    if (block.lifecycle !== undefined && typeof block.lifecycle !== 'boolean') fail(at + ': lifecycle must be true or false');
    if (block.portability !== undefined && typeof block.portability !== 'boolean') fail(at + ': portability must be true or false');
    if (block.lifecycle && !block.editable) fail(at + ': lifecycle requires editable: true');
    validateAvailability(block, at);
    if (block.editable !== undefined && typeof block.editable !== 'boolean') fail(at + ': editable must be true or false');
  },
  validateLinks(block, { entities, selections, workflows, at }) {
    const entity = entities.get(block.entity);
    if (!entity) fail(at + ': entity must be declared in this app');
    if (block.selection && selections.get(block.selection)?.entity !== block.entity) {
      fail(at + ': list must bind a selection for the same entity on this page');
    }
    validateAvailabilityLink(block, block.entity, workflows, at);
    const fields = new Map(allEntityFields(entity).map(field => [field.id, field]));
    for (const key of ['columns', ...optionalLists]) {
      for (const column of block[key] ?? []) {
        const field = fields.get(column);
        if (!field || (key !== 'columns' && !searchTypes.has(field.type) && !(key === 'filters' && field.type === 'reference'))) {
          fail(at + '.' + key + ': unknown or unsupported field ' + column);
        }
      }
    }
  },
  render(block, context) {
    const { appId, appPrefix = '', pageId, query = new URLSearchParams(), entities, locale } = context;
    const { t, msg, number, error: formatError } = locale;
    const heading = t(block.heading);
    const entity = entities.get(block.entity);
    const fields = new Map(allEntityFields(entity).map(field => [field.id, field]));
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
    const active = availabilityActiveIds(status, context);
    const state = row => active.has(row.id) ? 'held' : 'ready';
    const availability = status && ['held', 'ready'].includes(current('availability')) ? current('availability') : '';
    const archived = block.lifecycle && ['archived', 'all'].includes(current('archived')) ? current('archived') : 'active';
    const rows = context.readEntity(entity.id)
      .filter(row => !availability || state(row) === availability)
      .map(row => entity.computed?.length ? { ...row, values: computeEntityValues(entity, row) } : row);

    const results = listEntityRecords(rows, {
      search: { term, fields: block.search ?? [] }, filters, sort, descending, page, pageSize: block.pageSize ?? 20, archived
    });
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
    const search = block.search ? '<label>' + esc(msg('entity.search')) + ' <input name="' + name('q') + '" value="' + esc(term) + '" maxlength="100"></label>' : '';
    const selectors = [
      ...(block.filters ?? []).map(key => {
        const field = fields.get(key);
        const setting = filters.get(key);
        const value = setting === missingReference ? openReference : setting ?? '';
        const label = esc(msg('entity.filterBy', { field: t(field.label) }));
        if (field.type === 'reference') {
          const choices = context.readEntity(field.target).map(row =>
            '<option value="' + esc(row.id) + '"' + selected(value, row.id) + '>' +
            esc(recordLabel(row, entities.get(field.target))) + '</option>').join('');
          return '<label>' + label + '<select name="' + name('filter-' + key) + '"><option value="">' + esc(msg('entity.all')) + '</option>' +
            (field.required ? '' : '<option value="' + openReference + '"' + selected(value, openReference) + '>' + esc(msg('entity.unassigned')) + '</option>') +
            choices + '</select></label>';
        }
        if (field.type === 'boolean') {
          return '<label>' + label + '<select name="' + name('filter-' + key) + '"><option value="">' + esc(msg('entity.all')) + '</option>' +
            '<option value="true"' + selected(value, 'true') + '>' + esc(msg('entity.yes')) + '</option><option value="false"' +
            selected(value, 'false') + '>' + esc(msg('entity.no')) + '</option></select></label>';
        }
        return '<label>' + label + '<input name="' + name('filter-' + key) + '" value="' + esc(value) + '" maxlength="100"></label>';
      }),
      status ? '<label>' + esc(msg('entity.filterBy', { field: t(status.label) })) + '<select name="' + name('availability') + '"><option value="">' + esc(msg('entity.all')) + '</option>' +
        ['ready', 'held'].map(key => '<option value="' + key + '"' + selected(availability, key) + '>' + esc(t(status[key])) + '</option>').join('') +
        '</select></label>' : '',
      block.lifecycle ? '<label>' + esc(msg('entity.viewState')) + '<select name="' + name('archived') + '">' +
        '<option value="active"' + selected(archived, 'active') + '>' + esc(msg('entity.activeOnly')) + '</option>' +
        '<option value="archived"' + selected(archived, 'archived') + '>' + esc(msg('entity.archivedOnly')) + '</option>' +
        '<option value="all"' + selected(archived, 'all') + '>' + esc(msg('entity.allRecords')) + '</option></select></label>' : '',
      block.sort ? '<label>' + esc(msg('entity.sortBy')) + ' <select name="' + name('sort') + '"><option value="">' + esc(msg('entity.asEntered')) + '</option>' +
        block.sort.map(key => '<option value="' + key + '"' + selected(sort, key) + '>' + esc(t(fields.get(key).label)) + '</option>').join('') +
        '</select></label><label>' + esc(msg('entity.order')) + ' <select name="' + name('order') + '"><option value="asc">' + esc(msg('entity.ascending')) + '</option>' +
        '<option value="desc"' + selected(descending, true) + '>' + esc(msg('entity.descending')) + '</option></select></label>' : ''
    ].join('');
    const selectedId = block.selection ? context.pageState.read(block.selection).id : null;
    const renderRecordLink = makeRecordLink(msg('entity.selected'), msg('entity.view'));
    const tableHelpers = Object.freeze({ escape: esc, renderRecordLink });
    const visibleRows = results.rows.map(row => Object.freeze({
      selected: row.id === selectedId,
      cells: Object.freeze([...columns.map(field => entityDisplayText(field, row.values[field.id], context)),
        ...(status ? [t(status[state(row)])] : [])]),
      href: block.selection ? context.pageState.href(block.selection, row.id) : hrefFor({ record: row.id }),
      linkLabel: msg('entity.viewRecord', { label: row.values[columns[0].id] ?? row.id })
    }));
    const headers = [...columns.map(field => t(field.label)), ...(status ? [t(status.label)] : [])];
    const table = visibleRows.length ? (context.presentation ?? defaultPresentation).render('entityTableV1', makeDefaultTable(msg('entity.details')),
      Object.freeze({ caption: heading, headers: Object.freeze(headers),
        rows: Object.freeze(visibleRows) }), tableHelpers) : '';
    const mobile = visibleRows.length ?
      '<ul class="entity-mobile-cards" aria-label="' + esc(heading) + '">' + visibleRows.map(row =>
        '<li' + (row.selected ? ' data-selected' : '') + '><dl>' + headers.map((label, i) =>
          '<dt>' + esc(label) + '</dt><dd>' + esc(row.cells[i]) + '</dd>').join('') +
        '</dl>' + renderRecordLink(row) + '</li>').join('') + '</ul>' : '';
    const issue = context.formIssue?.blockId === block.id ? context.formIssue : undefined;
    const requestedRecord = issue?.recordId ?? limit('record', 60);
    const found = !block.selection && requestedRecord ? createEntityOperations(context).lookup(entity.id, requestedRecord) : null;
    const attempted = issue?.error.attemptedValues;
    const display = (field, value) => entityDisplayValue(field, value, context) || esc(msg('entity.notSet'));
    const recordIssue = issue && issue.recordId && found && issue.recordId === found.id ? issue : undefined;
    const differences = found && attempted ? entity.fields.filter(field => found.values[field.id] !== attempted[field.id])
      .map(field => '<li><strong>' + esc(t(field.label)) + '</strong><dl><dt>' + esc(msg('entity.current')) + '</dt><dd>' +
        display(field, found.values[field.id]) + '</dd><dt>' + esc(msg('entity.notSaved')) + '</dt><dd>' + display(field, attempted[field.id]) + '</dd></dl></li>').join('') : '';
    const conflict = recordIssue ? (recordIssue.error.code === 'entity-revision-conflict'
      ? '<div class="entity-conflict"><p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' +
        esc(formatError(recordIssue.error)) + '</p><p>' + esc(msg('entity.conflictNotice')) + '</p>' +
        (differences ? '<ul>' + differences + '</ul>' : '') + '</div>'
      : '<p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' + esc(formatError(recordIssue.error)) + '</p>') : '';
    const actionReturnQuery = esc(entityListReturnQuery(block, query));
    const actionBase = appPrefix + '/' + appId + '/' + block.id;
    const lifecycleControls = found && block.lifecycle ? '<form class="entity-lifecycle-form" method="post" action="' +
      actionBase + '/' + esc(found.id) + '/' + (found.archivedAt ? 'restore' : 'archive') + actionReturnQuery + '">' +
      '<input type="hidden" name="' + entityRevisionField + '" value="' + entityRevision(found) + '">' +
      '<button type="submit">' + esc(msg(found.archivedAt ? 'entity.restoreRecord' : 'entity.archiveRecord')) + '</button></form>' : '';
    const foundValues = found ? computeEntityValues(entity, found) : null;
    const detail = found ? '<section class="entity-detail"><h3>' + esc(msg('entity.recordDetails')) +
      (found.archivedAt ? ' <span class="record-state">' + esc(msg('entity.archivedBadge')) + '</span>' : '') + '</h3>' +
      conflict + '<a href="' + link({ record: '' }) +
      '">' + esc(msg('entity.closeDetails')) + '</a><dl>' + allEntityFields(entity).map(field => '<dt>' + esc(t(field.label)) + '</dt><dd>' +
      entityDisplayValue(field, foundValues[field.id], context) + '</dd>').join('') +
      (status ? '<dt>' + esc(t(status.label)) + '</dt><dd>' + esc(t(status[state(found)])) + '</dd>' : '') + '</dl>' +
      (block.editable && !found.archivedAt ? '<form method="post" action="' + actionBase + '/' + esc(found.id) + actionReturnQuery + '">' +
        '<input type="hidden" name="' + entityRevisionField + '" value="' + entityRevision(found) + '">' +
        renderEntityFields(entity, context, found.values) + '<button type="submit">' + esc(msg('entity.saveRecord')) + '</button></form>' : '') +
      lifecycleControls + '</section>' :
      !block.selection && current('record') ? '<p>' + esc(msg('entity.notFound')) + '</p>' : '';
    const pager = '<nav class="entity-pager" aria-label="' + esc(msg('entity.pagination', { heading })) + '">' +
      (results.current > 1 ? '<a href="' + link({ page: results.current - 1 }) + '">' + esc(msg('entity.previousPage')) + '</a>' : '') +
      '<span>' + esc(msg('entity.pageOf', { current: number(results.current), pages: number(results.pages) })) + '</span>' +
      (results.current < results.pages ? '<a href="' + link({ page: results.current + 1 }) + '">' + esc(msg('entity.nextPage')) + '</a>' : '') + '</nav>';
    // A GET form resets only this list's controls while preserving query state for other blocks.
    const retained = [...query].filter(([key]) => !key.startsWith(block.id + '.'))
      .map(([key, value]) => '<input type="hidden" name="' + esc(key) + '" value="' + esc(value) + '">').join('');
    const apply = '<button type="submit">' + esc(msg('entity.apply')) + '</button>';
    let controls = search + selectors + apply;
    if (block.compactFilters && selectors) {
      const applied = filters.size + Number(Boolean(availability)) + Number(Boolean(sort));
      const baseSummary = msg(block.sort ? 'entity.filtersAndSort' : 'entity.filters');
      const summary = applied ? msg('entity.filtersActive', { label: baseSummary, count: number(applied) }) : baseSummary;
      const clear = Object.fromEntries((block.filters ?? []).map(key => ['filter-' + key, '']));
      const reset = applied ? '<a href="' + link({ ...clear, availability: '', sort: '', order: '', page: '', record: '' }) +
        '">' + esc(msg(block.sort ? 'entity.clearFiltersAndSort' : 'entity.clearFilters')) + '</a>' : '';
      controls = '<div class="entity-primary-controls">' + search + apply + '</div>' +
        '<div class="entity-secondary-controls"><details><summary>' + esc(summary) + '</summary>' +
        '<div class="entity-secondary-grid">' + selectors + '<button type="submit">' + esc(msg('entity.applyFilters')) + '</button></div></details>' + reset + '</div>';
    }
    let portabilityPanel = '';
    if (block.portability) {
      const importIssue = issue && !issue.recordId ? issue : undefined;
      const preview = importIssue?.error?.importPreview;
      const importError = importIssue && !preview ? '<p class="workflow-form-error" role="alert" tabindex="-1" autofocus>' +
        esc(formatError(importIssue.error)) + '</p>' : '';
      const formatProblems = (headingLabel, items) => items.length ? '<div class="entity-import-issues"><strong>' + esc(headingLabel) + '</strong><ul>' +
        items.slice(0, 25).map(item => '<li>Row ' + esc(number(item.line)) + ': ' + esc(item.message) + '</li>').join('') +
        (items.length > 25 ? '<li>More rows omitted from display.</li>' : '') + '</ul></div>' : '';
      const previewPanel = preview ? '<div class="entity-import-preview" role="region" aria-label="Import preview">' +
        '<p>Checked <strong>' + esc(number(preview.totalRows)) + '</strong> row(s): <strong>' + esc(number(preview.valid.length)) +
        '</strong> valid, <strong>' + esc(number(preview.duplicates.length)) + '</strong> duplicate(s), <strong>' +
        esc(number(preview.rejected.length)) + '</strong> rejected.</p>' +
        formatProblems('Duplicates skipped', preview.duplicates) +
        formatProblems('Rejected rows', preview.rejected) +
        (preview.limitExceeded ? '<p class="workflow-form-error" role="alert">Importing ' + esc(number(preview.valid.length)) +
          ' rows exceeds the remaining capacity (' + esc(number(preview.remainingCapacity)) + ').</p>' : '') +
        (preview.valid.length && !preview.limitExceeded ? '<form method="post" action="' + actionBase + '/import' + actionReturnQuery + '">' +
          '<input type="hidden" name="stage" value="commit"><input type="hidden" name="digest" value="' + esc(preview.digest) + '">' +
          '<input type="hidden" name="csv" value="' + esc(importIssue.error.csv) + '">' +
          '<button type="submit">' + esc(msg('entity.confirmImport', { count: number(preview.valid.length) })) + '</button></form>' : '') +
        '</div>' : '';
      const exportUrl = actionBase + '/export.csv';
      const importForm = block.editable ? importError + previewPanel + '<form class="entity-import-form" method="post" action="' +
        actionBase + '/import' + actionReturnQuery + '"><input type="hidden" name="stage" value="preview">' +
        '<label>' + esc(msg('entity.importCsvLabel')) + ' <textarea name="csv" rows="5" maxlength="262144" required>' +
        esc(importIssue?.error?.csv ?? '') + '</textarea></label><button type="submit">' + esc(msg('entity.previewImport')) + '</button></form>' : '';
      portabilityPanel = '<details class="entity-portability"' + (importIssue ? ' open' : '') + '><summary>' +
        esc(msg('entity.importExport')) + '</summary><div class="entity-export-links"><a href="' + esc(exportUrl) + '">' +
        esc(msg('entity.exportCsv')) + '</a>' +
        (entity.computed?.length ? ' <a href="' + esc(exportUrl + '?includeComputed=1') + '">Download CSV (with computed columns)</a>' : '') +
        (block.lifecycle ? ' <a href="' + esc(exportUrl + '?includeArchived=1') + '">' + esc(msg('entity.exportAllCsv')) + '</a>' : '') +
        '</div>' + importForm + '</details>';
    }
    return '<section><h2>' + esc(heading) + '</h2>' +
      (block.description ? '<p>' + esc(t(block.description)) + '</p>' : '') + (search || selectors ?
      '<form class="entity-controls' + (block.compactFilters && selectors ? ' entity-controls-compact' : '') +
      '" method="get" action="' + esc(route) + '">' + retained + controls + '</form>' : '') +
      '<p>' + esc(msg(results.total === 1 ? 'entity.matchingRecord' : 'entity.matchingRecords', { count: number(results.total) })) + '</p>' +
      (table ? '<div class="entity-table entity-adaptive-table">' + table + '</div>' : '<p class="empty-state">' + esc(msg('entity.noMatchingRecords')) + '</p>') +
      mobile + pager + detail + portabilityPanel + '</section>';
  },
  action(block, context) {
    if (!block.editable) return { status: 404, message: 'Route not found.' };
    const ops = createEntityOperations(context);
    if (context.segments.length === 1) {
      if (context.segments[0] === 'import') {
        if (!block.portability) return { status: 404, message: 'Route not found.' };
        const csv = context.data.get('csv') ?? '';
        if (context.data.get('stage') === 'commit') {
          const result = ops.commitImport(block.entity, csv, context.data.get('digest'));
          return result.status ? { ...result, csv } : undefined;
        }
        const preview = ops.previewImport(block.entity, csv);
        if (preview.parseError) return { status: 422, code: 'entity-import-error', message: preview.parseError, csv };
        return { status: 200, code: 'entity-import-preview', importPreview: preview, csv };
      }
      const result = ops.update(block.entity, context.segments[0], context.data);
      return result.status ? result : undefined;
    }
    if (context.segments.length === 2 && block.lifecycle) {
      const [recordId, verb] = context.segments;
      if (verb === 'archive') {
        const result = ops.archive(block.entity, recordId, context.data);
        return result.status ? result : undefined;
      }
      if (verb === 'restore') {
        const result = ops.restore(block.entity, recordId, context.data);
        return result.status ? result : undefined;
      }
    }
    return { status: 404, message: 'Route not found.' };
  }
};
