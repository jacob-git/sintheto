import { pallattuVersion, readPallattuPackage, supportedPallattuVersions } from '../packs/pallattu-assets.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

const packageName = '@pallattu/table';
const mountPath = '/__sintheto/pallattu-table-client.mjs';
const allowedKeys = new Set(['id', 'text', 'state']);
const buildMountScript = vendorPath => `import { PallattuTable } from "${vendorPath}";
for (const panel of document.querySelectorAll("[data-sintheto-table]")) {
  const mount = panel.querySelector("[data-table-mount]");
  const fallback = panel.querySelector("[data-table-fallback]");
  try {
    new PallattuTable(mount, JSON.parse(panel.dataset.sinthetoTable));
    fallback.hidden = true;
  } catch (error) {
    mount.replaceChildren();
    console.error("Sintheto could not enhance this table:", error);
  }
}
`;

// The host chooses this pack. Definitions can select the capability but cannot import npm modules.
export function registerPallattuTable(registry, options = {}) {
  const pkg = readPallattuPackage('table', options);
  return registerTableWithModule(registry, pkg.esm(), { version: pkg.version });
}

export function registerTableWithModule(registry, moduleSource, { version = pallattuVersion } = {}) {
  if (!supportedPallattuVersions.includes(version)) {
    throw new Error('Unsupported ' + packageName + ' version: ' + version + '.');
  }
  const vendorPath = '/__sintheto/pallattu-table-' + version + '.mjs';
  const mountScript = buildMountScript(vendorPath);
  registry.register('table', {
    catalog: { provider: packageName, version },
    scripts: [mountPath],
    validate(block, at) {
      shape(block, ['type', 'heading', 'data', 'columns'], at);
      text(block.heading, at + '.heading');
      id(block.data, at + '.data'); list(block.columns, at + '.columns');
      const keys = new Set();
      for (const column of block.columns) {
        shape(column, ['key', 'label'], at + '.column');
        if (!allowedKeys.has(column.key) || keys.has(column.key)) fail(at + ': unknown or duplicate table column');
        keys.add(column.key);
        text(column.label, at + '.column.label');
      }
    },
    validateLinks(block, { workflows, at }) {
      if (!workflows.has(block.data)) fail(at + ': table data must refer to a workflow in this app');
    },
    render(block, { readRecords }) {
      const rows = readRecords(block.data).map(row => Object.fromEntries(
        block.columns.map(column => [column.key, row[column.key] ?? ''])
      ));
      const config = { rows, columns: block.columns, searchable: true, columnFilters: true };
      const th = block.columns.map(column => '<th scope="col">' + esc(column.label) + '</th>').join('');
      const tr = rows.map(row => '<tr>' + block.columns.map(column => '<td>' + esc(row[column.key]) + '</td>').join('') + '</tr>').join('');
      return '<section data-sintheto-table="' + esc(JSON.stringify(config)) + '"><h2>' + esc(block.heading) + '</h2>' +
        '<div data-table-mount></div><div data-table-fallback><table><caption>' + esc(block.heading) + '</caption>' +
        '<thead><tr>' + th + '</tr></thead><tbody>' + tr + '</tbody></table>' +
        (rows.length ? '' : '<p>No records yet.</p>') + '</div></section>';
    }
  });
  return new Map([[vendorPath, moduleSource], [mountPath, mountScript]]);
}
