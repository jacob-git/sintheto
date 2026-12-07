import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { pallattuVersion, readPallattuPackage, supportedPallattuVersions } from '../packs/pallattu-assets.mjs';
import { chartKinds, countsTable, workflowCounts } from '../packs/workflow-metrics.mjs';

const siblings = ['data', 'layout', 'charts', 'table'];
const mountPath = '/__sintheto/pallattu-deck-client.mjs';
const stylePathFor = version => '/__sintheto/pallattu-deck-' + version + '.css';
const sourcePathFor = (name, version) => '/__sintheto/pallattu-deck-' + name + '-' + version + '.mjs';
const buildMountScript = version => `${[...siblings, 'deck'].map(name => 'import "' + sourcePathFor(name, version) + '";').join('\n')}
const link = document.createElement("link");
link.rel = "stylesheet";
link.href = "${stylePathFor(version)}";
document.head.append(link);
const { PallattuDeck, createDefaultConfig } = globalThis.PallattuDeck;
for (const panel of document.querySelectorAll("[data-sintheto-deck]")) {
  const mount = panel.querySelector("[data-deck-mount]");
  try {
    const { config, datasets } = JSON.parse(panel.dataset.sinthetoDeck);
    mount.hidden = false;
    new PallattuDeck({
      config: createDefaultConfig(config), datasets, mode: "view", showToolbar: false,
      capabilities: { allowEdit: false, allowExport: false, allowShare: false }
    }).mount(mount);
  } catch (error) {
    mount.replaceChildren();
    mount.hidden = true;
    console.error("Sintheto could not enhance this dashboard:", error);
  }
}
`;

export function registerPallattuDeck(registry, options = {}) {
  const deck = readPallattuPackage('deck', { ...options, dependencies: siblings });
  const modules = new Map(siblings.map(name => [
    name,
    readPallattuPackage(name, { fromDirectory: deck.root, version: deck.version }).umd()
  ]));
  modules.set('deck', deck.umd());
  return registerDeckWithAssets(registry, modules, deck.deckCss(), { version: deck.version });
}

export function registerDeckWithAssets(registry, modules, stylesheet, { version = pallattuVersion } = {}) {
  if (!supportedPallattuVersions.includes(version)) {
    throw new Error('Unsupported @pallattu/deck version: ' + version + '.');
  }
  const stylePath = stylePathFor(version);
  const mountScript = buildMountScript(version);
  for (const name of [...siblings, 'deck']) {
    if (!modules.has(name)) throw new Error('Dashboard assets are missing ' + name);
  }
  registry.register('dashboard', {
    catalog: { provider: '@pallattu/deck', version },
    scripts: [mountPath],
    validate(block, at) {
      shape(block, ['type', 'id', 'heading', 'datasets', 'widgets'], at);
      id(block.id, at + '.id'); text(block.heading, at + '.heading');
      list(block.datasets, at + '.datasets'); list(block.widgets, at + '.widgets');
      if (block.datasets.length > 8 || block.widgets.length > 12) fail(at + ': dashboard exceeds pilot limits');
      const datasets = new Set(), widgets = new Set();
      for (const source of block.datasets) {
        shape(source, ['id', 'workflow'], at + '.dataset');
        id(source.id, at + '.dataset.id'); id(source.workflow, at + '.dataset.workflow');
        if (datasets.has(source.id)) fail(at + ': duplicate dataset id');
        datasets.add(source.id);
      }
      for (const widget of block.widgets) {
        shape(widget, ['id', 'type', 'title', 'dataset', 'kind'], at + '.widget');
        id(widget.id, at + '.widget.id'); text(widget.title, at + '.widget.title');
        if (widgets.has(widget.id)) fail(at + ': duplicate widget id');
        widgets.add(widget.id);
        if (!datasets.has(widget.dataset)) fail(at + ': widget must bind a declared dataset');
        if (!['table', 'chart'].includes(widget.type)) fail(at + ': unsupported dashboard widget');
        if (Object.hasOwn(widget, 'kind') && (widget.type !== 'chart' || !chartKinds.has(widget.kind))) {
          fail(at + ': unsupported dashboard chart kind');
        }
      }
    },
    validateLinks(block, { workflows, at }) {
      for (const source of block.datasets) {
        if (!workflows.has(source.workflow)) fail(at + ': dashboard datasets must refer to workflows in this app');
      }
    },
    render(block, { readRecords, workflowStates }) {
      const datasets = block.datasets.map(source => ({
        id: source.id, rows: workflowCounts(workflowStates(source.workflow), readRecords(source.workflow))
      }));
      const widgets = block.widgets.map((widget, i) => ({
        id: widget.id, type: widget.type, title: widget.title, datasetId: widget.dataset,
        position: { x: (i % 2) * 6, y: Math.floor(i / 2) * 5, w: 6, h: 5 },
        options: widget.type === 'chart'
          ? { chartType: widget.kind ?? 'bar', xField: 'state', yField: 'count' }
          : { columns: [{ key: 'state', label: 'Status' }, { key: 'count', label: 'Count' }], editable: false, exportable: false }
      }));
      const config = { id: block.id, title: block.heading, widgets };
      return '<section data-sintheto-deck="' + esc(JSON.stringify({ config, datasets })) + '"><h2>' +
        esc(block.heading) + '</h2><div class="pallattu-deck-mount" data-deck-mount hidden></div>' +
        datasets.map(dataset => countsTable(dataset.rows, 'Data: ' + dataset.id)).join('') + '</section>';
    }
  });
  return new Map([[mountPath, mountScript], [stylePath, stylesheet],
    ...[...siblings, 'deck'].map(name => [sourcePathFor(name, version), modules.get(name)])]);
}
