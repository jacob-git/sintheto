import { readFileSync } from 'node:fs';
import { maxBlueprintBytes, maxBlueprintLabelLength } from './validation.mjs';

const appSchema = JSON.parse(readFileSync(new URL('../docs/app-v1.schema.json', import.meta.url), 'utf8'));
const release = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const id = { $ref: '#/$defs/id' };
const label = { type: 'string', minLength: 1, maxLength: maxBlueprintLabelLength, pattern: '\\S' };
const shape = (properties, required = Object.keys(properties)) =>
  ({ type: 'object', additionalProperties: false, properties, required });
const list = (items, maxItems = 100) => ({ type: 'array', minItems: 1, maxItems, items, uniqueItems: true });
const kind = { enum: ['bar', 'horizontalBar', 'donut'] };
const stock = {
  text: ['Static heading and text.', { heading: 'About', body: 'Welcome to this workspace.' }],
  'content-index': ['Find and browse approved content pages using a same-app search form.',
    { id: 'guide', heading: 'Find a guide', searchLabel: 'Find by topic', pages: ['first-week', 'policies'] }],
  'content-page': ['Content with an introduction and optional sections.', { heading: 'Help', body: 'Start here.' }],
  form: ['An introduction and an entity creation form.', { id: 'add-item', heading: 'Add an item', entity: 'items' }],
  'browse-detail': ['Desktop table and mobile cards sharing one detail selection.',
    { id: 'browse', entity: 'items', selection: 'item', list: { heading: 'Items', columns: ['name'] }, detail: { heading: 'Details', fields: ['name'] } }],
  'operations-overview': ['Summarize workflow counts and totals with shortcuts to app pages.',
    { eyebrow: 'Spend operations', heading: 'Review the queue', body: 'See what needs a decision.', source: 'requests',
      links: [{ page: 'home', label: 'Overview' }], metrics: [{ label: 'All requests' }] }],
  workflow: ['Save submissions in a declared state machine.',
    { id: 'requests', heading: 'Requests', fieldLabel: 'Request', initial: 'new', states: [{ id: 'new', label: 'New', next: ['done'] }, { id: 'done', label: 'Done' }] }],
  'workflow-intake': ['Show a workflow submission form on a separate page.',
    { heading: 'Submit a request', source: 'requests' }],
  'entity-copy': ['Copy selected scalar fields between groups of related rows into an empty destination.',
    { id: 'copy-slots', heading: 'Copy a roster', entity: 'slots', groupBy: 'service', copyFields: ['role', 'arrival'],
      fromLabel: 'Copy from', toLabel: 'Copy to', submitLabel: 'Copy slots' }],
  'entity-form': ['Create a row in a declared entity.', { id: 'add-item', heading: 'Add an item', entity: 'items' }],
  'entity-list': ['List, filter and select rows in a declared entity.',
    { id: 'browse', heading: 'Items', entity: 'items', columns: ['name'] }],
  'entity-detail': ['Show a row from this page’s declared selection.', { heading: 'Item', selection: 'item' }],
  layout: ['Group nested blocks into a stack, regions, or section.',
    { mode: 'stack', blocks: [{ type: 'text', heading: 'About', body: 'Welcome.' }] }],
  records: ['Link workflow records to a declared detail route.',
    { heading: 'Requests', source: 'requests', detailPage: 'request' }],
  record: ['Show the record on a route that declares a workflow source.', { heading: 'Request details' }]
};
const optional = {
  'connector-table': [
    'Display rows returned by an installed connector operation.',
    { heading: 'Equipment', connector: 'demo-catalog', operation: 'list', input: { catalog: 'equipment' }, columns: ['item', 'units'] },
    shape({ type: { const: 'connector-table' }, heading: label, connector: id, operation: id, input: { type: 'object' }, columns: list(id) })
  ],
  table: [
    'Render selected workflow row fields with the optional Pallattu table.',
    { heading: 'Requests', data: 'requests', columns: [{ key: 'text', label: 'Request' }] },
    shape({ type: { const: 'table' }, heading: label, data: id, columns: list(shape({ key: { enum: ['id', 'text', 'state'] }, label }), 3) })
  ],
  chart: [
    'Chart aggregate counts by workflow state.',
    { heading: 'Request counts', data: 'requests', kind: 'bar' },
    shape({ type: { const: 'chart' }, heading: label, data: id, kind }, ['type', 'heading', 'data'])
  ],
  dashboard: [
    'Show a view-only dashboard of aggregate workflow counts.',
    { id: 'review-dashboard', heading: 'Review dashboard', datasets: [{ id: 'requests', workflow: 'requests' }],
      widgets: [{ id: 'counts', type: 'chart', title: 'Request counts', dataset: 'requests' }] },
    shape({ type: { const: 'dashboard' }, id, heading: label, datasets: list(shape({ id, workflow: id }), 8),
      widgets: list(shape({ id, type: { enum: ['chart', 'table'] }, title: label, dataset: id, kind }, ['id', 'type', 'title', 'dataset']), 12) })
  ]
};

export function exportCatalog(registry) {
  const schema = structuredClone(appSchema);
  const refs = new Map(schema.$defs.block.oneOf.map(({ $ref }) => {
    const definition = schema.$defs[$ref.split('/').at(-1)];
    return [definition.properties.type.const, $ref];
  }));
  schema.$defs.block.oneOf = [];
  const capabilities = registry.catalogEntries().map(({ type, action, nested, metadata }) => {
    const builtin = metadata?.builtin === true ? refs.get(type) : undefined;
    const known = { 'connector-table': 'mock-catalog', table: '@pallattu/table', chart: '@pallattu/charts', dashboard: '@pallattu/deck' };
    const source = Object.hasOwn(known, type) && metadata?.provider === known[type] ? optional[type] : null;
    const documented = builtin && Object.hasOwn(stock, type) ? stock[type] : source;
    let ref = builtin;
    if (!ref) {
      ref = '#/$defs/installed-' + type;
      schema.$defs['installed-' + type] = {
        allOf: [{ type: 'object', properties: { type: { const: type } }, required: ['type'] },
          structuredClone(metadata?.schema ?? source?.[2] ?? {})]
      };
    }
    schema.$defs.block.oneOf.push({ $ref: ref });
    const summary = metadata?.summary ?? documented?.[0] ?? null;
    const example = metadata?.example ?? (documented ? { type, ...documented[1] } : null);
    return { type, summary, action, nested, provider: metadata?.provider ?? (builtin ? 'sintheto' : 'host'),
      version: metadata?.version ?? (builtin ? release : null), schemaRef: ref,
      signature: metadata?.schema || builtin || source ? 'declared' : 'runtime-only', example };
  });
  if (!capabilities.length) schema.$defs.block = { not: {} };
  return { catalogVersion: 1, runtimeVersion: release, definitionVersion: 1, capabilities, schema,
    limits: { definitionBytes: maxBlueprintBytes, blocksPerApp: 500, itemsPerList: 100 },
    packs: registry.installedPacks().sort((a, b) => a.id.localeCompare(b.id)),
    connectors: registry.catalogConnectors() };
}
