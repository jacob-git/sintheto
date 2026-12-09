import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { builderPath, builderScriptPath } from '../src/application.mjs';
import { createAppServer, createBuiltinRegistry } from '../src/index.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { paletteGroups } from '../src/studio-builder.mjs';
import { mountShowcaseStudio } from '../src/studio.mjs';

test('Visual Studio Builder serves three-pane workspace, starter payloads, and drag-and-drop script', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sintheto-builder-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const server = createAppServer({
    registry: createBuiltinRegistry(),
    storage: createMemoryStorage(),
    getDefinitions: () => ({ apps: new Map(), errors: [] }),
    mountStudio: srv => mountShowcaseStudio(srv, dir)
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;

  // Studio landing links directly to Visual Builder and per-starter builder deep links.
  const studioRes = await fetch(origin + '/__sintheto/studio');
  assert.equal(studioRes.status, 200);
  const studioHtml = await studioRes.text();
  assert.match(studioHtml, new RegExp('href="' + builderPath + '"'));
  assert.match(studioHtml, new RegExp('href="' + builderPath + '#starter=purchase-approvals"'));

  // Builder HTML page renders three-pane shell and embeds all starters under script-src 'self'.
  const builderRes = await fetch(origin + builderPath);
  assert.equal(builderRes.status, 200);
  const csp = builderRes.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self'/);
  const html = await builderRes.text();
  assert.match(html, /class="builder-shell"/);
  assert.match(html, /class="builder-left"/);
  assert.match(html, /id="builder-canvas-region"/);
  assert.match(html, /class="builder-right"/);
  assert.match(html, /id="builder-json-output"/);
  assert.match(html, /draggable="true"/);

  const dataMatch = /<script type="application\/json" id="sintheto-builder-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(dataMatch, 'Expected embedded builder bootstrap JSON');
  const bootstrap = JSON.parse(dataMatch[1].replace(/\\u003c/g, '<'));
  assert.equal(bootstrap.starters.length, 8);
  assert.ok(bootstrap.starters.every(s => s.definition?.version === 1 && s.definition?.id));

  // All 15 palette component types are rendered in the palette.
  const declaredTypes = paletteGroups.flatMap(g => g.items.map(i => i.type));
  assert.equal(declaredTypes.length, 15);
  for (const type of declaredTypes) {
    assert.ok(html.includes('data-palette-type="' + type + '"'), 'Missing palette item: ' + type);
  }

  // Client JS module serves cleanly and covers every palette type + drag-and-drop + undo/redo.
  const jsRes = await fetch(origin + builderScriptPath);
  assert.equal(jsRes.status, 200);
  assert.match(jsRes.headers.get('content-type') || '', /text\/javascript/);
  const js = await jsRes.text();
  assert.match(js, /application\/x-sintheto-palette/);
  assert.match(js, /application\/x-sintheto-block/);
  assert.match(js, /validateDraft/);
  assert.match(js, /undoStack/);
  for (const type of declaredTypes) {
    assert.ok(js.includes("case '" + type + "':"), 'Missing client factory for palette type: ' + type);
  }
  assert.match(html, /\.check-grid/);
  assert.match(html, /\.sub-card/);
  assert.match(js, /appendEntityListFields/);
  assert.match(js, /Show queue search and status filters/);
  assert.match(js, /Track elapsed hours deadline/);
  assert.match(js, /Visible columns/);
  assert.match(js, /KPI metrics/);
  assert.match(js, /Output columns \(comma-separated\)/);
  assert.match(html, /id="builder-data-panel"/);
  assert.match(html, /id="builder-workflows-panel"/);
  assert.match(html, /data-rail-tab="data"/);
  assert.match(html, /data-rail-tab="workflows"/);
  assert.match(js, /renderDataPanel/);
  assert.match(js, /renderWorkflowsPanel/);
  assert.match(js, /pruneRemovedEntityField/);
  assert.match(js, /pruneRemovedWorkflowState/);
  assert.match(js, /On create routing rules/);
  assert.match(html, /id="builder-theme-preset"/);
  assert.match(html, /\.preview-kpi-grid/);
  assert.match(html, /\.preview-chart/);
  assert.match(js, /THEME_PRESETS/);
  assert.match(js, /renderSvgChart/);
  assert.match(js, /renderBlockPreview/);
});
