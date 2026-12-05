import { pagePath } from '../application.mjs';
import { createEntityOperations, listEntityRecords } from '../entity-operations.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { entityDisplayValue, renderEntityFields } from './entity-form.mjs';

const searchTypes = new Set(['text', 'number', 'boolean']);
const optionalLists = ['search', 'filters', 'sort'];
function keyList(value, at) {
  list(value, at);
  for (const key of value) id(key, at);
  if (new Set(value).size !== value.length) fail(at + ': duplicate field');
}
const selected = (left, right) => left === right ? ' selected' : '';
const queryKey = (block, key) => block.id + '.' + key;

export const entityListCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'entity', 'columns', 'search', 'filters', 'sort', 'pageSize', 'editable', 'selection', 'presentation'], at);
    text(block.heading, at + '.heading');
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
    if (block.presentation === 'adaptive' && !block.selection) fail(at + ': adaptive lists require a shared selection');
    if (block.editable !== undefined && typeof block.editable !== 'boolean') fail(at + ': editable must be true or false');
  },
  validateLinks(block, { entities, selections, at }) {
    const entity = entities.get(block.entity);
    if (!entity) fail(at + ': entity must be declared in this app');
    if (block.selection && selections.get(block.selection)?.entity !== block.entity) {
      fail(at + ': list must bind a selection for the same entity on this page');
    }
    const fields = new Map(entity.fields.map(field => [field.id, field]));
    for (const key of ['columns', ...optionalLists]) {
      for (const column of block[key] ?? []) {
        if (!fields.has(column) || (key !== 'columns' && !searchTypes.has(fields.get(column).type))) {
          fail(at + '.' + key + ': unknown or unsupported field ' + column);
        }
      }
    }
  },
  render(block, context) {
    const { appId, pageId, query = new URLSearchParams(), entities } = context;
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
      if (value) filters.set(key, value);
    }
    const rawPage = current('page');
    const page = /^\d{1,7}$/.test(rawPage) ? Number(rawPage) : 1;
    const rows = context.readEntity(entity.id);
    const results = listEntityRecords(rows, {
      search: { term, fields: block.search ?? [] }, filters, sort, descending, page, pageSize: block.pageSize ?? 20
    });
    const route = pagePath(appId, pageId);
    const link = overrides => {
      const params = new URLSearchParams(query);
      for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined || value === '') params.delete(name(key));
        else params.set(name(key), String(value));
      }
      return esc(route + (params.size ? '?' + params.toString() : ''));
    };
    const selectors = [
      block.search ? '<label>Search <input name="' + name('q') + '" value="' + esc(term) + '" maxlength="100"></label>' : '',
      ...(block.filters ?? []).map(key => {
        const field = fields.get(key);
        const value = filters.get(key) ?? '';
        const label = 'Filter by ' + esc(field.label);
        if (field.type === 'boolean') {
          return '<label>' + label + '<select name="' + name('filter-' + key) + '"><option value="">All</option>' +
            '<option value="true"' + selected(value, 'true') + '>Yes</option><option value="false"' +
            selected(value, 'false') + '>No</option></select></label>';
        }
        return '<label>' + label + '<input name="' + name('filter-' + key) + '" value="' + esc(value) + '" maxlength="100"></label>';
      }),
      block.sort ? '<label>Sort by <select name="' + name('sort') + '"><option value="">As entered</option>' +
        block.sort.map(key => '<option value="' + key + '"' + selected(sort, key) + '>' + esc(fields.get(key).label) + '</option>').join('') +
        '</select></label><label>Order <select name="' + name('order') + '"><option value="asc">Ascending</option>' +
        '<option value="desc"' + selected(descending, true) + '>Descending</option></select></label>' : ''
    ].join('');
    const ts = columns.map(field => '<th scope="col">' + esc(field.label) + '</th>').join('');
    const selectedId = block.selection ? context.pageState.read(block.selection).id : null;
    const presented = results.rows.map(row => {
      const active = row.id === selectedId;
      const href = block.selection ? esc(context.pageState.href(block.selection, row.id)) : link({ record: row.id });
      const values = columns.map(field => entityDisplayValue(field, row.values[field.id], context));
      const control = '<a href="' + href + '"' + (active ? ' aria-current="true"' : '') + ' aria-label="View record ' +
        esc(row.values[columns[0].id] ?? row.id) + '">' + (active ? 'Selected' : 'View') + '</a>';
      return { active, values, control };
    });
    const body = presented.map(row => '<tr' + (row.active ? ' data-selected' : '') + '>' +
      row.values.map(value => '<td>' + value + '</td>').join('') + '<td>' + row.control + '</td></tr>').join('');
    const mobile = block.presentation === 'adaptive' && presented.length ?
      '<ul class="entity-mobile-cards" aria-label="' + esc(block.heading) + '">' + presented.map(row =>
        '<li' + (row.active ? ' data-selected' : '') + '><dl>' + columns.map((field, i) =>
          '<dt>' + esc(field.label) + '</dt><dd>' + row.values[i] + '</dd>').join('') +
        '</dl>' + row.control + '</li>').join('') + '</ul>' : '';
    const found = !block.selection && current('record') ? createEntityOperations(context).lookup(entity.id, limit('record', 60)) : null;
    const detail = found ? '<section class="entity-detail"><h3>Record details</h3><a href="' + link({ record: '' }) +
      '">Close details</a><dl>' + entity.fields.map(field => '<dt>' + esc(field.label) + '</dt><dd>' +
      entityDisplayValue(field, found.values[field.id], context) + '</dd>').join('') + '</dl>' +
      (block.editable ? '<form method="post" action="/' + appId + '/' + block.id + '/' + esc(found.id) + '">' +
        renderEntityFields(entity, context, found.values) + '<button type="submit">Save record</button></form>' : '') + '</section>' :
      !block.selection && current('record') ? '<p>That record was not found.</p>' : '';
    const pager = '<nav class="entity-pager" aria-label="' + esc(block.heading) + ' pagination">' +
      (results.current > 1 ? '<a href="' + link({ page: results.current - 1 }) + '">Previous page</a>' : '') +
      '<span>Page ' + results.current + ' of ' + results.pages + '</span>' +
      (results.current < results.pages ? '<a href="' + link({ page: results.current + 1 }) + '">Next page</a>' : '') + '</nav>';
    // A GET form resets only this list's controls while preserving query state for other blocks.
    const retained = [...query].filter(([key]) => !key.startsWith(block.id + '.'))
      .map(([key, value]) => '<input type="hidden" name="' + esc(key) + '" value="' + esc(value) + '">').join('');
    return '<section><h2>' + esc(block.heading) + '</h2>' + (selectors ?
      '<form class="entity-controls" method="get" action="' + esc(route) + '">' + retained + selectors +
      '<button type="submit">Apply</button></form>' : '') +
      '<p>' + results.total + ' matching ' + (results.total === 1 ? 'record' : 'records') + '</p>' +
      (body ? '<div class="entity-table' + (block.presentation === 'adaptive' ? ' entity-adaptive-table' : '') +
        '"><table><caption>' + esc(block.heading) + '</caption><thead><tr>' +
        ts + '<th scope="col">Details</th></tr></thead><tbody>' + body + '</tbody></table></div>' : '<p>No records match.</p>') +
      mobile + pager + detail + '</section>';
  },
  action(block, context) {
    if (!block.editable || context.segments.length !== 1) return { status: 404, message: 'Route not found.' };
    const result = createEntityOperations(context).update(block.entity, context.segments[0], context.data);
    return result.status ? result : undefined;
  }
};
