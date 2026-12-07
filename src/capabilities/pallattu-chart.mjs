import { esc } from '../render.mjs';
import { fail, id, shape, text } from '../validation.mjs';
import { pallattuVersion, readPallattuPackage, supportedPallattuVersions } from '../packs/pallattu-assets.mjs';
import { chartKinds, countsTable, workflowCounts } from '../packs/workflow-metrics.mjs';

const mountPath = '/__sintheto/pallattu-chart-client.mjs';
const buildMountScript = vendorPath => `import { PallattuChart } from "${vendorPath}";
for (const panel of document.querySelectorAll("[data-sintheto-chart]")) {
  const mount = panel.querySelector("[data-chart-mount]");
  try {
    mount.hidden = false;
    new PallattuChart(mount, JSON.parse(panel.dataset.sinthetoChart));
  } catch (error) {
    mount.replaceChildren();
    mount.hidden = true;
    console.error("Sintheto could not enhance this chart:", error);
  }
}
`;

export function registerPallattuChart(registry, options = {}) {
  const pkg = readPallattuPackage('charts', options);
  return registerChartWithModule(registry, pkg.esm(), { version: pkg.version });
}
export function registerChartWithModule(registry, moduleSource, { version = pallattuVersion } = {}) {
  if (!supportedPallattuVersions.includes(version)) {
    throw new Error('Unsupported @pallattu/charts version: ' + version + '.');
  }
  const vendorPath = '/__sintheto/pallattu-charts-' + version + '.mjs';
  const mountScript = buildMountScript(vendorPath);
  registry.register('chart', {
    catalog: { provider: '@pallattu/charts', version },
    scripts: [mountPath],
    validate(block, at) {
      shape(block, ['type', 'heading', 'data', 'kind'], at);
      text(block.heading, at + '.heading'); id(block.data, at + '.data');
      if (Object.hasOwn(block, 'kind') && !chartKinds.has(block.kind)) fail(at + ': unsupported chart kind');
    },
    validateLinks(block, { workflows, at }) {
      if (!workflows.has(block.data)) fail(at + ': chart data must refer to a workflow in this app');
    },
    render(block, { readRecords, workflowStates }) {
      const data = workflowCounts(workflowStates(block.data), readRecords(block.data));
      const config = { type: block.kind ?? 'bar', xField: 'state', yField: 'count', data };
      return '<section data-sintheto-chart="' + esc(JSON.stringify(config)) + '"><h2>' + esc(block.heading) + '</h2>' +
        '<div class="pallattu-chart-mount" data-chart-mount hidden></div>' + countsTable(data, block.heading + ' data') + '</section>';
    }
  });
  return new Map([[vendorPath, moduleSource], [mountPath, mountScript]]);
}
