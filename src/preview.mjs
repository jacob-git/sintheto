import { appReview } from './app-review.mjs';
import { canReadApp, canReview, canSubmit, canWriteApp } from './access.mjs';
import { appPages, pagePath, previewPath, studioAppPrefix, studioPath, studioPreviewPath, walkBlocks } from './application.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { validate } from './definition.mjs';
import { installCatalogRehearsal, renderCatalogFixture } from './packs/mock-catalog.mjs';
import { esc } from './render.mjs';
import { createPreviewTargetCheck } from './preview-target.mjs';
import { attachAppRuntime, createAppServer } from './server.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';
import { tokenCss } from './theme.mjs';
import { maxBlueprintBytes } from './validation.mjs';

const maxChanges = 150;
function validatedCopy(input, registry) {
  const raw = JSON.stringify(input);
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxBlueprintBytes) {
    throw new Error('Preview requires a JSON definition no larger than 128 KiB.');
  }
  return validate(JSON.parse(raw), registry);
}

export function compareBlueprints(previous, draft) {
  const entries = [];
  let truncated = false;
  const display = value => {
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    return text.length > 450 ? text.slice(0, 450) + '…' : text;
  };
  function visit(before, after, breadcrumb) {
    if (Object.is(before, after)) return;
    if (entries.length >= maxChanges) { truncated = true; return; }
    if (before && after && typeof before === 'object' && typeof after === 'object' &&
        Array.isArray(before) === Array.isArray(after)) {
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      for (const key of keys) visit(Object.hasOwn(before, key) ? before[key] : undefined,
        Object.hasOwn(after, key) ? after[key] : undefined, [...breadcrumb, Array.isArray(after) ? '#' + (Number(key) + 1) : key]);
      return;
    }
    entries.push({
      path: breadcrumb.join(' / ') || 'Blueprint',
      kind: before === undefined ? 'Added' : after === undefined ? 'Removed' : 'Changed',
      before: before === undefined ? null : display(before), after: after === undefined ? null : display(after)
    });
  }
  visit(previous, draft, []);
  return { entries, truncated };
}

export function createMemoryStorage() {
  const collections = new Map();
  const receipts = new Set();
  const key = (scope, app, collection) => JSON.stringify([scope, app, collection]);
  return {
    reset() { collections.clear(); receipts.clear(); },
    read: (scope, app, collection) => structuredClone(collections.get(key(scope, app, collection)) ?? []),
    save(scope, app, collection, rows) {
      if (rows.length > 1000) throw new Error('Preview collection is full.');
      collections.set(key(scope, app, collection), structuredClone(rows));
    },
    writeReceipt(app, collection, receipt) {
      const receiptKey = key('receipt', app + ':' + collection, receipt.id);
      if (!receipts.has(receiptKey) && receipts.size >= 5000) throw new Error('Preview receipt limit reached.');
      receipts.add(receiptKey);
    }
  };
}

function seedSampleRecords(app, registry, storage, fixtures) {
  const supplied = new Set(fixtures.filter(fixture => fixture.scope === 'workflow').map(fixture => fixture.collection));
  const outcomes = [];
  for (const page of appPages(app)) {
    for (const { block, capability } of walkBlocks(page.blocks, registry)) {
      if (block.type !== 'workflow' || supplied.has(block.id)) continue;
      if (app.access || block.access) {
        outcomes.push({ heading: block.heading, reason: 'No sample was added. This workflow needs an authorized requester.' });
        continue;
      }
      const readEntity = entity => storage.read('entity', app.id, entity);
      const data = new URLSearchParams({ text: 'Sample request (preview only)' });
      for (const field of block.numberFields ?? []) data.set(field.id, '1');
      for (const field of block.textFields ?? []) {
        if (field.required) data.set(field.id, field.choices?.[0] ?? 'Fictional preview value');
      }
      for (const field of block.referenceFields ?? []) {
        const first = field.required && readEntity(field.target)[0];
        if (first) data.set(field.id, first.id);
      }
      // Use the same built-in submission as a real form, with only disposable storage.
      const result = capability.action(block, { segments: [], data, readEntity,
        readRecords: () => storage.read('workflow', app.id, block.id),
        saveRecords: rows => storage.save('workflow', app.id, block.id, rows)
      });
      if (result?.status) {
        outcomes.push({ heading: block.heading, reason: result.message });
      }
    }
  }
  return outcomes;
}

function rehearsalNotes(app, registry, targetReport) {
  const integrations = [];
  const workflows = [];
  for (const page of appPages(app)) {
    for (const { block } of walkBlocks(page.blocks, registry)) {
      if (block.type === 'connector-table') integrations.push({ page: page.id, block });
      if (block.type === 'workflow' && block.access) workflows.push(block);
    }
  }
  const connectorNotes = integrations.length ? '<details><summary>Integration rehearsal · ' + integrations.length +
    '</summary><p>Fictional demo-catalog data only. The app frame shows the available case; both outcomes below use the same ' +
    'table renderer. No connector handler runs. Confirm credentials, service permissions, and data access separately on the target.</p>' +
    integrations.slice(0, 10).map(({ page, block }) => '<p><strong>' + esc(page) + ' · ' + esc(block.heading) +
      '</strong></p><div class="values"><div><strong>Available · fictional rows</strong>' + renderCatalogFixture(block, 'available') +
      '</div><div><strong>Unavailable · simulated failure</strong>' + renderCatalogFixture(block, 'unavailable') + '</div></div>').join('') +
    (integrations.length > 10 ? '<p>Showing the first 10 connector blocks.</p>' : '') + '</details>' : '';
  if (!app.access) return connectorNotes;
  const permitted = (actor, workflow, action) => canWriteApp(app, actor) && (action === 'submit' ? canSubmit(workflow, actor) :
    canReview(workflow, actor, { createdBy: 'fictional-other-user' }));
  const actors = [null, ...app.access.readRoles.map(role => ({ id: 'fictional-role', roles: [role] }))];
  const roleNotes = '<details><summary>Role rehearsal · blueprint rules</summary>' +
    '<p>Fictional single-role accounts only. This table never grants access. Role listings are not proof of identity mapping, ' +
    'tenant access, or live sign-in. Review counts assume a request by another user; protected workflows disallow self-review.</p>' +
    '<div class="rehearsal-table"><table><thead><tr><th scope="col">Simulated account</th><th scope="col">Declared by target</th>' +
    '<th scope="col">Open app</th><th scope="col">Write to app</th><th scope="col">Protected workflows: submit</th>' +
    '<th scope="col">Protected workflows: review</th></tr></thead><tbody>' +
    actors.map(actor => {
      const role = actor?.roles[0];
      const listed = !role ? 'Not applicable' : !targetReport?.roles ? 'Not checked' :
        targetReport.roles.present.includes(role) ? 'Listed' : 'Not listed';
      const count = action => workflows.filter(workflow => permitted(actor, workflow, action)).length + ' of ' + workflows.length;
      return '<tr><th scope="row">' + esc(role ?? 'Signed out') + '</th><td>' + listed + '</td><td>' +
        (canReadApp(app, actor) ? 'Allowed' : 'Denied') + '</td><td>' + (canWriteApp(app, actor) ? 'Allowed' : 'Denied') +
        '</td><td>' + count('submit') + '</td><td>' + count('review') + '</td></tr>';
    }).join('') + '</tbody></table></div></details>';
  return connectorNotes + roleNotes;
}

const css = `
:root{color-scheme:light;${tokenCss(lightPalette)};--preview-gutter:clamp(1rem,3vw,2.5rem)}
*{box-sizing:border-box}
body{margin:0;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.5 ${uiFont}}
.review-bar{border-bottom:1px solid var(--sin-border);background:var(--sin-surface)}
.review-bar>div{min-height:4rem;display:flex;align-items:center;justify-content:space-between;gap:.75rem}
.review-bar>div,main{width:min(100%,83rem);margin-inline:auto;padding-inline:var(--preview-gutter)}
.review-brand{display:inline-flex;align-items:center;gap:.55rem;font-weight:720;letter-spacing:-.03em}
.review-brand svg{width:1.9rem;height:1.9rem;flex:none}
main{padding-block:clamp(1rem,3vw,2.4rem) 3rem}
.review-heading{display:flex;justify-content:space-between;align-items:end;flex-wrap:wrap;gap:.7rem 1.2rem;margin-bottom:.9rem}
h1{margin:0;font-size:clamp(1.7rem,4.4vw,2.8rem);line-height:1.12;letter-spacing:-.048em;overflow-wrap:anywhere}
p{max-width:65ch;margin:.45rem 0 0;color:var(--sin-muted);font-size:.89rem}
nav{display:inline-flex;gap:.28rem;padding:.25rem;border:1px solid var(--sin-border);border-radius:.7rem;background:var(--sin-surface)}
a{color:var(--sin-accent-text);font-size:.88rem;font-weight:640;text-underline-offset:.2em}
nav a{display:block;padding:.35rem .68rem;border-radius:.45rem;text-decoration:none}
nav a[aria-current]{background:var(--sin-accent-surface);color:var(--sin-accent-text);font-weight:720}
a:focus-visible,summary:focus-visible,iframe:focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
.preview-stage{min-width:0;padding:clamp(.35rem,1.4vw,1rem);border:1px solid var(--sin-border);border-radius:1rem;background:var(--sin-accent-surface)}
iframe{display:block;width:100%;height:47rem;max-height:85vh;margin:auto;border:1px solid var(--sin-input-border);border-radius:.7rem;background:var(--sin-surface)}
iframe.phone{width:min(100%,390px);border-radius:1.15rem}
details{margin:1rem 0;padding:1rem;border:1px solid var(--sin-border);border-radius:.85rem;background:var(--sin-surface)}
.rehearsal-table{overflow:auto}.rehearsal-table table,.values table{border-collapse:collapse}
.rehearsal-table th,.rehearsal-table td,.values th,.values td{padding:.45rem .65rem;text-align:left;border-bottom:1px solid var(--sin-border)}
.values>div{min-width:0}.values h2{font-size:1rem}.values .entity-table{overflow:auto}
summary{font-weight:690;cursor:pointer}.diff{padding:0;list-style:none}
.app-review code{white-space:pre-wrap;overflow-wrap:anywhere}.diff li{padding:.65rem 0;border-top:1px solid var(--sin-border);overflow-wrap:anywhere}
.values{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.75rem}
.values pre{margin:.25rem 0;padding:.6rem;border-radius:.4rem;background:var(--sin-canvas);white-space:pre-wrap;overflow-wrap:anywhere}
`;
function review(app, diff, mode, studio, appPrefix, skippedSamples, targetReport, rehearsal, summary, startsEmpty) {
  const phone = mode === 'phone';
  const link = (value, title, current) =>
    '<a href="?device=' + value + '"' + (current ? ' aria-current="true"' : '') + '>' + title + '</a>';
  const beforeAfter = (title, value) => '<div><strong>' + title + '</strong><pre>' +
    (value === null ? '(not present)' : esc(value)) + '</pre></div>';
  const sampleNotes = skippedSamples.length ? '<details><summary>Sample rows not added (' + skippedSamples.length + ')</summary>' +
    '<p>The draft is still available. Enter suitable fictional data using the app form.</p><ul>' +
    skippedSamples.slice(0, 25).map(({ heading, reason }) => '<li><strong>' + esc(heading) + '</strong>: ' + esc(reason) + '</li>').join('') +
    '</ul>' + (skippedSamples.length > 25 ? '<p>Showing the first 25 workflows.</p>' : '') + '</details>' : '';
  const targetNotes = targetReport ? '<details' + (targetReport.issues.length ? ' open' : '') +
    '><summary>Release target check · ' + (targetReport.issues.length || 'no') + (targetReport.issues.length === 1 ? ' issue' : ' issues') +
    '</summary><p>Compared with a supplied catalog for runtime ' + esc(targetReport.version) +
    '. This checks declarations, not live sign-in, data, or integrations. Preview stays isolated.</p>' +
    (targetReport.issues.length ? '<ul>' + targetReport.issues.map(({ label, reason }) =>
      '<li><strong>' + esc(label) + '</strong>: ' + esc(reason) + '</li>').join('') + '</ul>' :
      '<p>The supplied catalog matches the capabilities used by this draft.</p>') + '</details>' : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Draft review | ' + esc(app.title) + '</title><style>' + css + '</style></head><body>' +
    '<header class="review-bar"><div><span class="review-brand">' + sinthetoMark + 'Draft preview</span>' +
    (studio ? '<a href="' + studioPath + '">Back to Studio</a>' : '') + '</div></header><main>' +
    '<div class="review-heading"><div><h1>' + esc(app.title) + '</h1><p>' + (startsEmpty ?
      'This preview starts without records. Add fictional data to test the app.' : 'Try the app with sample data.') +
    ' Preview records are not saved with the draft.</p></div>' +
    '<nav aria-label="Preview width">' + link('desktop', 'Desktop', !phone) + link('phone', 'Phone', phone) + '</nav></div>' +
    targetNotes + '<div class="preview-stage"><iframe class="' + (phone ? 'phone' : 'desktop') + '" title="' + (phone ? 'Phone' : 'Desktop') +
    ' app preview" sandbox="allow-forms allow-same-origin" src="' + esc(pagePath(app.id, 'home', undefined, appPrefix)) + '"></iframe></div>' + sampleNotes + rehearsal + summary +
    (studio ? '<details>' : '<details open>') + '<summary>Blueprint changes</summary>' +
    (diff.entries.length ? '<ul class="diff">' + diff.entries.map(change =>
      '<li><strong>' + esc(change.kind) + ': ' + esc(change.path) + '</strong><div class="values">' +
      beforeAfter('Before', change.before) + beforeAfter('After', change.after) + '</div></li>').join('') + '</ul>' :
      '<p>No changes to review.</p>') +
    (diff.truncated ? '<p>Only the first ' + maxChanges + ' changes are shown.</p>' : '') + '</details></main></body></html>';
}

export function createPreviewWorkspace({ target, rehearseIntegrations = false, appThemes } = {}) {
  // Never share the live registry, assets, storage or effect hooks.
  const registry = createBuiltinRegistry();
  if (rehearseIntegrations === true) installCatalogRehearsal(registry);
  const checkTarget = createPreviewTargetCheck(target, registry);
  const storage = createMemoryStorage();
  let definitions = { apps: new Map(), errors: [] };
  let current;
  let diff;
  let skippedSamples = [];
  let startsEmpty = false;
  let targetReport;
  let rehearsal = '';
  let summary = '';
  function seedRecords(app, fixtures) {
    storage.reset();
    for (const fixture of fixtures ?? []) storage.save(fixture.scope, app.id, fixture.collection, fixture.rows);
    // A null fixture preset means intentionally empty, not synthetic rehearsal rows.
    startsEmpty = fixtures === null;
    skippedSamples = startsEmpty ? [] : seedSampleRecords(app, registry, storage, fixtures);
  }
  return {
    registry,
    replace(draft, base, fixtures = []) {
      const app = validatedCopy(draft, registry);
      const before = base === undefined ? undefined : validatedCopy(base, registry);
      if (before && before.id !== app.id) throw new Error('Compare drafts with the same app ID.');
      const comparison = compareBlueprints(before ?? {}, app);
      targetReport = checkTarget(app);
      rehearsal = rehearsalNotes(app, registry, targetReport);
      summary = appReview(before, app, registry);
      seedRecords(app, fixtures);
      current = app;
      diff = comparison;
      definitions = { apps: new Map([[app.id, app]]), errors: [] };
    },
    resetRecords(fixtures = []) {
      if (!current) throw new Error('Open a draft before resetting its preview.');
      seedRecords(current, fixtures);
    },
    currentId: () => current?.id,
    current: () => current && structuredClone(current),
    runtime(studioRoutes, authenticate, server) {
      const appPrefix = server ? studioAppPrefix : '';
      const options = {
        registry, storage, getDefinitions: () => definitions, studioRoutes, authenticate, appPrefix, appThemes,
        reviewPath: server ? studioPreviewPath : previewPath,
        previewReview: (mode, actor) => current && canReadApp(current, actor) ?
          review(current, diff, mode, Boolean(studioRoutes), appPrefix, skippedSamples, targetReport, rehearsal, summary, startsEmpty) : null
      };
      return server ? attachAppRuntime(server, options) : createAppServer(options);
    }
  };
}

export function createDraftPreviewServer({ draft, base, target, rehearseIntegrations }) {
  const workspace = createPreviewWorkspace({ target, rehearseIntegrations });
  workspace.replace(draft, base);
  return workspace.runtime();
}
