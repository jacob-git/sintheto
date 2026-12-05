import { checkConnectorInput, invokeConnector } from '../connectors.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

const catalogs = {
  equipment: [
    { item: 'Projector', units: 4, available: true },
    { item: 'Laptop', units: 8, available: true }
  ],
  supplies: [
    { item: 'Notebooks', units: 30, available: true },
    { item: 'Sticky notes', units: 0, available: false }
  ]
};

const version = '1.0.0';
const connectorTable = {
  catalog: { provider: 'mock-catalog', version },
  validate(block, at) {
    shape(block, ['type', 'heading', 'connector', 'operation', 'input', 'columns'], at);
    text(block.heading, at + '.heading');
    id(block.connector, at + '.connector'); id(block.operation, at + '.operation');
    list(block.columns, at + '.columns');
    for (const column of block.columns) id(column, at + '.column');
    if (new Set(block.columns).size !== block.columns.length) fail(at + ': duplicate column');
  },
  validateLinks(block, { registry, at }) {
    const operation = registry.getConnector(block.connector)?.operations[block.operation];
    if (!operation) fail(at + ': connector operation is not installed');
    checkConnectorInput(operation, block.input, at + '.input');
    for (const column of block.columns) if (!Object.hasOwn(operation.rows, column)) fail(at + ': unknown output column');
  },
  render(block, { registry }) {
    const operation = registry.getConnector(block.connector).operations[block.operation];
    const heading = '<h2>' + esc(block.heading) + '</h2>';
    let rows;
    try { rows = invokeConnector(operation, block.input); }
    catch {
      return '<section>' + heading + '<p role="status">Catalog data is unavailable. Refresh to try again.</p></section>';
    }
    const labels = block.columns.map(column => '<th scope="col">' + esc(column) + '</th>').join('');
    const content = rows.map(row => '<tr>' + block.columns.map(column => '<td>' + esc(row[column]) + '</td>').join('') + '</tr>').join('');
    return '<section>' + heading + (rows.length ? '<div class="entity-table"><table><caption>' + esc(block.heading) +
      '</caption><thead><tr>' + labels + '</tr></thead><tbody>' + content + '</tbody></table></div>' :
      '<p>No catalog entries.</p>') + '</section>';
  }
};

export const mockCatalogPack = {
  id: 'mock-catalog',
  version,
  capabilities: { 'connector-table': connectorTable },
  connectors: {
    'demo-catalog': {
      permissions: ['fixtures:read'],
      operations: {
        list: {
          input: { catalog: { type: 'text', choices: Object.keys(catalogs) } },
          rows: { item: 'text', units: 'number', available: 'boolean' },
          run(input) { return catalogs[input.catalog]; }
        }
      }
    }
  }
};
