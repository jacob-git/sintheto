import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { builderPath, builderSavePath, builderScriptPath, builderValidatePath } from '../src/application.mjs';
import { createAppServer, createBuiltinRegistry } from '../src/index.mjs';
import { createMemoryStorage } from '../src/preview.mjs';
import { paletteGroups } from '../src/studio-builder.mjs';
import { createStudioServer, mountShowcaseStudio } from '../src/studio.mjs';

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
  assert.match(html, /data-view-mode="flow"/);
  assert.match(html, /id="builder-flow-pane"/);
  assert.match(html, /draggable="true"/);

  const dataMatch = /<script type="application\/json" id="sintheto-builder-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(dataMatch, 'Expected embedded builder bootstrap JSON');
  const bootstrap = JSON.parse(dataMatch[1].replace(/\\u003c/g, '<'));
  assert.equal(bootstrap.starters.length, 8);
  assert.ok(bootstrap.starters.every(s => s.definition?.version === 1 && s.definition?.id));

  // All 16 palette component types are rendered in the palette.
  const declaredTypes = paletteGroups.flatMap(g => g.items.map(i => i.type));
  assert.equal(declaredTypes.length, 16);
  for (const type of declaredTypes) {
    assert.ok(html.includes('data-palette-type="' + type + '"'), 'Missing palette item: ' + type);
  }

  // Client JS module serves cleanly and covers every palette type + drag-and-drop + undo/redo.
  const jsRes = await fetch(origin + builderScriptPath);
  assert.equal(jsRes.status, 200);
  assert.match(jsRes.headers.get('content-type') || '', /text\/javascript/);
  const js = await jsRes.text();
  execFileSync(process.execPath, ['--check', '--input-type=module'], { input: js });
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
  assert.match(csp, /connect-src 'self'/);
  assert.equal(bootstrap.localMode, true);
  assert.ok(Array.isArray(bootstrap.installedCapabilities) && bootstrap.installedCapabilities.includes('text'));
  assert.match(html, /\[hidden\]\{display:none !important\}/);
  assert.match(html, /id="builder-save-server"/);
  assert.match(html, /data-palette-type="chart"[^>]*>[\s\S]*?Optional pack/);
  assert.match(html, /data-palette-type="pallattu-form"[^>]*>[\s\S]*?Optional pack/);

  // Static export query omits server-save controls and switches localMode off.
  const staticRes = await fetch(origin + builderPath + '?static=1');
  assert.equal(staticRes.status, 200);
  const staticHtml = await staticRes.text();
  assert.doesNotMatch(staticHtml, /id="builder-save-server"/);
  const staticMatch = /<script type="application\/json" id="sintheto-builder-data">([\s\S]*?)<\/script>/.exec(staticHtml);
  const staticData = JSON.parse(staticMatch[1].replace(/\\u003c/g, '<'));
  assert.equal(staticData.localMode, false);
  assert.equal(staticData.installedCapabilities, null);
});

test('Visual Studio Builder validates and saves drafts on the local Studio server with revision safety', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'sintheto-builder-save-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const studio = createStudioServer({ draftDirectory: dir });
  await once(studio.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(done => { studio.close(done); studio.closeAllConnections(); }));
  const origin = 'http://127.0.0.1:' + studio.address().port;

  const pageRes = await fetch(origin + builderPath);
  assert.equal(pageRes.status, 200);
  const pageHtml = await pageRes.text();
  const bootstrap = JSON.parse(/<script type="application\/json" id="sintheto-builder-data">([\s\S]*?)<\/script>/.exec(pageHtml)[1].replace(/\\u003c/g, '<'));

  const validDef = {
    version: 1,
    id: 'builder-roundtrip',
    title: 'Builder Roundtrip Desk',
    blocks: [{ type: 'text', heading: 'Hello Builder', body: 'Verified by runtime validate.' }]
  };

  // Cross-origin POST is rejected cleanly.
  const crossRes = await fetch(origin + builderValidatePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ definition: validDef })
  });
  assert.equal(crossRes.status, 403);

  // Valid definition passes server validate().
  const valOkRes = await fetch(origin + builderValidatePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ definition: validDef })
  });
  assert.equal(valOkRes.status, 200);
  const valOk = await valOkRes.json();
  assert.equal(valOk.ok, true);
  assert.equal(valOk.id, 'builder-roundtrip');
  assert.ok(valOk.fingerprint);

  // Invalid definition fails server validate() with 422 and actionable error.
  const badRes = await fetch(origin + builderValidatePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ definition: { version: 1, id: 'BAD ID', title: '' } })
  });
  assert.equal(badRes.status, 422);
  const badBody = await badRes.json();
  assert.equal(badBody.ok, false);
  assert.ok(badBody.error);

  // Stale revision is rejected with 409.
  const staleRes = await fetch(origin + builderSavePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ definition: validDef, revision: 'stale-revision-0' })
  });
  assert.equal(staleRes.status, 409);

  // Matching revision saves into the Studio runtime and serves live preview.
  const saveRes = await fetch(origin + builderSavePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ definition: validDef, revision: bootstrap.revision })
  });
  assert.equal(saveRes.status, 200);
  const saveBody = await saveRes.json();
  assert.equal(saveBody.ok, true);
  assert.notEqual(saveBody.revision, bootstrap.revision);

  const liveRes = await fetch(origin + saveBody.previewHref);
  assert.equal(liveRes.status, 200);
  const liveHtml = await liveRes.text();
  assert.match(liveHtml, /Builder Roundtrip Desk/);
  assert.match(liveHtml, /Hello Builder/);

  // Validate multi-page blueprint using text.links, workflow.detailPage, and workflow.intakePage.
  const multiPageFlowDef = {
    version: 1,
    id: 'builder-flow-check',
    title: 'Builder Flow Check',
    pages: [
      {
        id: 'home',
        title: 'Home',
        blocks: [{ type: 'text', heading: 'Start', body: 'Submit a request.', links: [{ page: 'intake', label: 'New request' }] }]
      },
      {
        id: 'intake',
        title: 'Intake',
        blocks: [{ type: 'workflow-intake', heading: 'New request', source: 'requests' }]
      },
      {
        id: 'queue',
        title: 'Queue',
        blocks: [
          {
            type: 'workflow',
            id: 'requests',
            heading: 'Requests',
            fieldLabel: 'Title',
            initial: 'new',
            detailPage: 'detail',
            intakePage: 'intake',
            states: [{ id: 'new', label: 'New', next: [] }]
          }
        ]
      },
      {
        id: 'detail',
        title: 'Detail',
        recordSource: 'requests',
        blocks: [{ type: 'record', heading: 'Details' }]
      }
    ]
  };
  const flowOkRes = await fetch(origin + builderValidatePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ definition: multiPageFlowDef })
  });
  assert.equal(flowOkRes.status, 200);

  const badFlowDef = structuredClone(multiPageFlowDef);
  badFlowDef.pages[0].blocks[0].links = [{ page: 'missing', label: 'Broken' }];
  const flowBadRes = await fetch(origin + builderValidatePath, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ definition: badFlowDef })
  });
  assert.equal(flowBadRes.status, 422);
});
