import { readFileSync } from 'node:fs';
import { builderPath, builderSavePath, builderScriptPath, builderValidatePath, docsPath, getStartedPath, studioPath } from './application.mjs';
import { esc } from './render.mjs';
import { BUILDER_THEME_PRESETS, builderCss } from './studio-builder-styles.mjs';
import { sinthetoMark } from './ui-design.mjs';

export { builderPath, builderScriptPath };

function stripModuleExports(source) {
  return source
    .replace(/^import\s+[^;]*['"]\.\/studio-builder-flow\.mjs['"];?\n?/gm, '')
    .replace(/^export\s+(?=(?:const|let|var|function|class)\b)/gm, '');
}

const loadBuilderSource = file => stripModuleExports(readFileSync(new URL(file, import.meta.url), 'utf8'));

export const builderScript = [
  loadBuilderSource('./studio-builder-flow.mjs'),
  loadBuilderSource('./studio-builder-flow-ui.mjs'),
  readFileSync(new URL('./studio-builder-client.mjs', import.meta.url), 'utf8')
].join('\n');

export const paletteGroups = [
  {
    id: 'content',
    title: 'Content & Layout',
    items: [
      { type: 'text', label: 'Text section', detail: 'Heading and body copy' },
      { type: 'content-page', label: 'Article page', detail: 'Intro and structured sections' },
      { type: 'layout', label: 'Columns / Layout', detail: 'Responsive multi-block container' }
    ]
  },
  {
    id: 'forms',
    title: 'Forms & Inputs',
    items: [
      { type: 'entity-form', label: 'Entity form', detail: 'Validated record creation form' },
      { type: 'form', label: 'Guided form', detail: 'Intro plus typed entity inputs' },
      { type: 'pallattu-form', label: 'Pallattu form', detail: 'Progressive @pallattu/forms entity form' },
      { type: 'workflow-intake', label: 'Workflow intake', detail: 'Dedicated request submission form' }
    ]
  },
  {
    id: 'tables',
    title: 'Tables & Views',
    items: [
      { type: 'entity-list', label: 'Entity table', detail: 'Searchable, filterable, editable list' },
      { type: 'browse-detail', label: 'Master-detail', detail: 'Synchronized table and side detail' },
      { type: 'records', label: 'Workflow register', detail: 'Read-only list linking to details' }
    ]
  },
  {
    id: 'workflows',
    title: 'Workflows',
    items: [
      { type: 'workflow', label: 'Workflow queue', detail: 'States, approvals, and request intake' }
    ]
  },
  {
    id: 'analytics',
    title: 'Analytics & Integrations',
    items: [
      { type: 'operations-overview', label: 'KPI overview', detail: 'Summary counts, totals, and drill-downs' },
      { type: 'chart', label: 'Chart', detail: 'Bar, horizontal bar, or donut chart' },
      { type: 'dashboard', label: 'Dashboard', detail: 'Multi-widget chart and table board' },
      { type: 'table', label: 'Pallattu table', detail: 'Sortable workflow table widget' },
      { type: 'connector-table', label: 'External API table', detail: 'Bound external connector rows' }
    ]
  }
];

export function renderBuilderPage({ starters = [], initialDraft = null, localMode = false, revision = '', previewHref = '', installedCapabilities = null, showcase = false } = {}) {
  const initialPayload = {
    starters,
    initialDraft,
    localMode,
    revision,
    previewHref,
    installedCapabilities,
    themePresets: BUILDER_THEME_PRESETS,
    validatePath: builderValidatePath,
    savePath: builderSavePath,
    showcase
  };
  const safeJson = JSON.stringify(initialPayload).replace(/</g, '\\u003c');
  const installedSet = Array.isArray(installedCapabilities) ? new Set(installedCapabilities) : null;

  const starterOptions = [
    '<option value="__blank">Blank app</option>',
    ...starters.map(item => '<option value="' + esc(item.id) + '">' + esc(item.name) + ' (starter)</option>')
  ].join('');

  const paletteHtml = paletteGroups.map(group =>
    '<div class="palette-group" data-palette-group="' + esc(group.id) + '">' +
    '<h3>' + esc(group.title) + '</h3>' +
    '<div class="palette-list">' +
    group.items.map(item => {
      const optionalNote = installedSet && !installedSet.has(item.type)
        ? '<span class="palette-item-badge">Optional pack</span>'
        : '';
      return '<button type="button" class="palette-item" draggable="true" data-palette-type="' + esc(item.type) + '">' +
        '<strong>' + esc(item.label) + '</strong><span>' + esc(item.detail) + '</span>' + optionalNote + '</button>';
    }).join('') +
    '</div></div>'
  ).join('');

  const topNav = [
    '<a href="' + esc(builderPath) + '" aria-current="page">Visual Builder</a>',
    '<a href="' + esc(studioPath) + '">Templates</a>',
    '<a href="' + esc(docsPath) + '">Docs</a>',
    '<a href="' + esc(getStartedPath) + '">Get Started</a>',
    '<a href="/">Home</a>'
  ].join('');

  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Visual Builder | Sintheto Studio</title>' +
    '<style>' + builderCss + '</style></head><body>' +
    '<a class="skip-link" href="#builder-canvas-region">Skip to canvas</a>' +
    '<header class="builder-bar"><div class="builder-bar-inner">' +
    '<span class="builder-brand-wrap"><a class="builder-brand" href="' + esc(studioPath) + '">' + sinthetoMark + '<span>Sintheto Studio</span></a>' +
    '<span class="builder-badge">Visual Builder</span></span>' +
    '<nav class="builder-top-nav" aria-label="Studio navigation">' + topNav + '</nav>' +
    '</div></header>' +

    '<section class="builder-toolbar" aria-label="Builder controls"><div class="builder-toolbar-inner">' +
    '<div class="toolbar-group">' +
    '<label class="toolbar-label" for="builder-starter-select">Starter</label>' +
    '<select id="builder-starter-select" class="builder-select">' + starterOptions + '</select>' +
    '<div class="segmented" role="group" aria-label="Workspace view">' +
    '<button type="button" data-view-mode="canvas" aria-pressed="false">Canvas</button>' +
    '<button type="button" data-view-mode="split" aria-pressed="true">Split</button>' +
    '<button type="button" data-view-mode="flow" aria-pressed="false">Flow</button>' +
    '<button type="button" data-view-mode="json" aria-pressed="false">JSON</button>' +
    '</div>' +
    '<div class="segmented" role="group" aria-label="Canvas device">' +
    '<button type="button" data-device-mode="desktop" aria-pressed="true">Desktop</button>' +
    '<button type="button" data-device-mode="phone" aria-pressed="false">Phone</button>' +
    '</div>' +
    '<div class="segmented" role="group" aria-label="Canvas theme">' +
    '<button type="button" data-theme-mode="light" aria-pressed="true">Light</button>' +
    '<button type="button" data-theme-mode="dark" aria-pressed="false">Dark</button>' +
    '</div>' +
    '<label class="toolbar-label" for="builder-theme-preset">Preset</label>' +
    '<select id="builder-theme-preset" class="builder-select">' +
    '<option value="default">Sintheto Violet</option>' +
    '<option value="northline">Northline Indigo</option>' +
    '<option value="facilities">Facilities Teal</option>' +
    '<option value="service-desk">Service Desk Blue</option>' +
    '<option value="editorial">Resource Editorial</option>' +
    '<option value="midnight">Midnight Dark</option>' +
    '</select>' +
    '</div>' +

    '<div class="toolbar-group">' +
    '<button type="button" id="builder-undo" class="btn" disabled>Undo</button>' +
    '<button type="button" id="builder-redo" class="btn" disabled>Redo</button>' +
    '<span id="builder-validity" class="validity-pill is-valid" role="status">Valid v1</span>' +
    (localMode ? '<button type="button" id="builder-save-server" class="btn btn-primary">Save to Studio</button>' +
      '<a id="builder-open-preview" class="btn" href="' + esc(previewHref) + '"' + (initialDraft ? '' : ' hidden') + '>Open live preview</a>' : '') +
    '<button type="button" id="builder-copy-json" class="btn">Copy JSON</button>' +
    '<button type="button" id="builder-download-json" class="btn' + (localMode ? '' : ' btn-primary') + '">Download .json</button>' +
    '<button type="button" id="builder-import-btn" class="btn">Import .json</button>' +
    '<input id="builder-import-input" type="file" accept=".json,application/json" hidden>' +
    '<span id="builder-status" class="toolbar-status" role="status" aria-live="polite"></span>' +
    '</div>' +
    '</div></section>' +

    '<div class="builder-shell">' +
    '<aside class="builder-left" aria-label="Pages, components, data and workflows">' +
    '<div class="rail-tabs" role="tablist" aria-label="Builder left panels">' +
    '<button type="button" role="tab" data-rail-tab="build" aria-selected="true">Build</button>' +
    '<button type="button" role="tab" data-rail-tab="data" aria-selected="false">Data</button>' +
    '<button type="button" role="tab" data-rail-tab="workflows" aria-selected="false">Workflows</button>' +
    '</div>' +
    '<div id="builder-build-panel" class="rail-tab-panel" role="tabpanel">' +
    '<section class="rail-section" aria-labelledby="pages-heading">' +
    '<div class="rail-header"><h2 id="pages-heading" class="rail-title">Pages</h2>' +
    '<button type="button" id="builder-add-page" class="btn btn-sm">+ Add page</button></div>' +
    '<ul id="builder-pages-list" class="page-list"></ul>' +
    '</section>' +
    '<section class="rail-section" aria-labelledby="palette-heading">' +
    '<div class="rail-header"><h2 id="palette-heading" class="rail-title">Components</h2></div>' +
    '<label class="sr-only" for="builder-palette-filter" hidden>Filter components</label>' +
    '<input id="builder-palette-filter" class="palette-filter" type="search" placeholder="Filter components..." aria-label="Filter components">' +
    '<p class="inspector-note">Drag a component onto the canvas or click to add it to the active page.</p>' +
    '<div id="builder-palette-groups">' + paletteHtml + '</div>' +
    '</section>' +
    '</div>' +
    '<div id="builder-data-panel" class="rail-tab-panel" role="tabpanel" hidden></div>' +
    '<div id="builder-workflows-panel" class="rail-tab-panel" role="tabpanel" hidden></div>' +
    '</aside>' +

    '<main id="builder-canvas-region" class="builder-center mode-split" tabindex="-1">' +
    '<section class="canvas-pane" aria-label="App canvas">' +
    '<div id="builder-canvas-frame" class="canvas-frame is-light">' +
    '<div id="builder-canvas-content"></div>' +
    '</div>' +
    '</section>' +
    '<section id="builder-flow-pane" class="flow-pane" aria-label="Page flow map"></section>' +
    '<section class="json-pane" aria-label="Live JSON blueprint">' +
    '<div class="json-pane-head"><h2>Blueprint JSON source</h2>' +
    '<span id="builder-json-bytes" class="json-stats">0 B / 128 KiB</span></div>' +
    '<div id="builder-validation-box" class="validation-box is-valid"></div>' +
    '<pre class="json-pre" tabindex="0"><code id="builder-json-output"></code></pre>' +
    '</section>' +
    '</main>' +

    '<aside class="builder-right" aria-label="Property inspector">' +
    '<div id="builder-inspector"></div>' +
    '</aside>' +
    '</div>' +

    '<script type="application/json" id="sintheto-builder-data">' + safeJson + '</script>' +
    '<script type="module" src="' + esc(builderScriptPath) + '"></script>' +
    '</body></html>';
}
