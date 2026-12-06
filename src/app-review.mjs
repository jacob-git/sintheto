import { isDeepStrictEqual as same } from 'node:util';
import { appPages, walkBlocks } from './application.mjs';
import { esc } from './render.mjs';

const subjects = ['Pages', 'Records', 'Workflow rules and actions', 'Permissions', 'Integrations'];
const limits = { items: 12, details: 6 };
const fields = new Set(['textFields', 'numberFields', 'referenceFields', 'fieldLabel']);
const policies = new Set(['states', 'events', 'durable', 'decisionActions', 'initial', 'exclusiveActive']);
const omit = (input, ...keys) => Object.fromEntries(Object.entries(input).filter(([key]) => !keys.includes(key)));
const row = (group, key, label, where, value) => [JSON.stringify([group, key]), { group, label, where, value }];

function inventory(app, registry) {
  if (!app) return new Map();
  const out = [row('Pages', 'app', 'App shell', '', { title: app.title, presentation: app.presentation,
    translations: app.translations, navigation: appPages(app).map(page => page.id) })];
  // Keep page content separate from behavior, while retaining place and order on the page.
  function visual(block) {
    if (block.type === 'workflow') return omit(block, 'access', ...policies, ...fields);
    if (block.type === 'connector-table') return omit(block, 'connector', 'operation', 'input', 'columns');
    const children = registry.get(block.type).children?.(block);
    return children ? { ...block, blocks: children.map(visual) } : block;
  }
  for (const entity of app.entities ?? []) out.push(row('Records', entity.id, entity.label + ' (' + entity.id + ')', '', entity));
  if (app.access) out.push(row('Permissions', 'app', 'App access', '', app.access));
  for (const page of appPages(app)) {
    out.push(row('Pages', ['page', page.id], page.title + ' (' + page.id + ')', '',
      { ...page, blocks: page.blocks.map(visual) }));
    for (const { block, at } of walkBlocks(page.blocks, registry)) {
      if (block.type === 'workflow') {
        const label = block.heading + ' (' + block.id + ')';
        out.push(row('Workflow rules and actions', block.id, label, page.id, {
          ...Object.fromEntries(Object.entries(block).filter(([key]) => policies.has(key) || fields.has(key))),
          page: page.id, intakePage: block.intakePage, detailPage: block.detailPage
        }));
        if (block.access) out.push(row('Permissions', block.id, label, page.id, block.access));
      }
      if (block.type === 'connector-table') out.push(row('Integrations', [page.id, at], block.heading, page.id,
        { connector: block.connector, operation: block.operation, input: block.input, columns: block.columns }));
    }
  }
  return new Map(out);
}

function excerpts(before, after) {
  const result = [];
  function visit(left, right, path) {
    if (result.length > limits.details || same(left, right)) return;
    if (left != null && right != null && typeof left === 'object' && typeof right === 'object' &&
        Array.isArray(left) === Array.isArray(right)) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        visit(Object.hasOwn(left, key) ? left[key] : undefined, Object.hasOwn(right, key) ? right[key] : undefined,
          [...path, Array.isArray(left) ? '#' + (Number(key) + 1) : key]);
        if (result.length > limits.details) break;
      }
    } else result.push({ path: path.join(' / '), before: left, after: right });
  }
  visit(before, after, []);
  return result;
}
const show = value => {
  if (value === undefined) return 'Not set';
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  return esc(raw.length > 180 ? raw.slice(0, 180) + '…' : raw);
};

export function appReview(before, after, registry) {
  const old = inventory(before, registry);
  const next = inventory(after, registry);
  const changes = new Map(subjects.map(group => [group, []]));
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const left = old.get(key), right = next.get(key);
    const details = excerpts(left?.value, right?.value);
    if (!details.length) continue;
    const { group, label, where } = right ?? left;
    changes.get(group).push({ label, where, details, kind: !left ? 'Added' : !right ? 'Removed' : 'Changed' });
  }
  const approval = [
    ['Records', 'Confirm compatibility or a migration plan before changing stored record fields.'],
    ['Workflow rules and actions', 'Have the workflow owner confirm routing, decisions, and how in-flight requests will be handled.'],
    ['Permissions', 'Have the access owner confirm who can open, submit, and review on the release target.'],
    ['Integrations', 'Have the integration owner confirm the target connection and permitted data scope.']
  ].filter(([group]) => changes.get(group).length);
  return '<section class="app-review" aria-label="App change review"><h2>App change review</h2>' +
    '<p>' + (before ? 'Compared with the selected baseline.' : 'No baseline supplied. Review this draft as a new app.') +
    ' This reviews blueprint definitions, not live records. It does not approve or publish anything.</p>' +
    [...changes].map(([group, rows]) => '<details' + (rows.length && before ? ' open' : '') + '><summary>' + group + ' · ' + rows.length +
      '</summary>' + (rows.length ? '<ul class="diff">' + rows.slice(0, limits.items).map(({ kind, label, where, details }) =>
        '<li><strong>' + kind + ': ' + esc(label) + '</strong>' + (where ? ' · page ' + esc(where) : '') + '<ul>' +
        details.slice(0, limits.details).map(change => '<li>' + esc(change.path || 'Definition') + ': <code>' +
          show(change.before) + '</code> → <code>' + show(change.after) + '</code></li>').join('') +
        (details.length > limits.details ? '<li>More changes in the blueprint.</li>' : '') + '</ul></li>').join('') + '</ul>' +
        (rows.length > limits.items ? '<p>Showing the first ' + limits.items + ' entries.</p>' : '') : '<p>No changes.</p>') + '</details>').join('') +
    '<h3>Before publishing</h3>' + (approval.length ? '<ul>' + approval.map(([, note]) => '<li>' + note + '</li>').join('') +
      '</ul>' : '<p>No record, workflow, access, or integration changes were identified in this comparison.</p>') + '</section>';
}
