import { canReadApp } from './access.mjs';
import { randomUUID } from 'node:crypto';
import { appPages, pagePath, previewPath, studioAppPrefix, studioPath, studioPreviewPath, walkBlocks } from './application.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { validate } from './definition.mjs';
import { esc } from './render.mjs';
import { attachAppRuntime, createAppServer } from './server.mjs';
import { enterDurableState } from './workflow-durable.mjs';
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

function seedSampleRecords(app, registry, storage) {
  for (const page of appPages(app)) {
    for (const { block } of walkBlocks(page.blocks, registry)) {
      if (block.type !== 'workflow' || block.access || block.referenceFields?.some(field => field.required)) continue;
      const sample = { id: randomUUID(), text: 'Sample request (preview only)', state: block.initial };
      const values = Object.fromEntries((block.numberFields ?? [])
        .map(field => [field.id, field.min ?? Math.min(1, field.max ?? 1)]));
      if (Object.keys(values).length) sample.values = values;
      const { record } = enterDurableState(block, sample, undefined, Date.now());
      if (record) storage.save('workflow', app.id, block.id, [record]);
    }
  }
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
summary{font-weight:690;cursor:pointer}.diff{padding:0;list-style:none}
.diff li{padding:.65rem 0;border-top:1px solid var(--sin-border);overflow-wrap:anywhere}
.values{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.75rem}
.values pre{margin:.25rem 0;padding:.6rem;border-radius:.4rem;background:var(--sin-canvas);white-space:pre-wrap;overflow-wrap:anywhere}
`;
function review(app, diff, mode, studio, appPrefix) {
  const phone = mode === 'phone';
  const link = (value, title, current) =>
    '<a href="?device=' + value + '"' + (current ? ' aria-current="true"' : '') + '>' + title + '</a>';
  const beforeAfter = (title, value) => '<div><strong>' + title + '</strong><pre>' +
    (value === null ? '(not present)' : esc(value)) + '</pre></div>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Draft review | ' + esc(app.title) + '</title><style>' + css + '</style></head><body>' +
    '<header class="review-bar"><div><span class="review-brand">' + sinthetoMark + 'Draft preview</span>' +
    (studio ? '<a href="' + studioPath + '">Back to Studio</a>' : '') + '</div></header><main>' +
    '<div class="review-heading"><div><h1>' + esc(app.title) + '</h1><p>Try the app with sample data. Changes are discarded when the preview server stops.</p></div>' +
    '<nav aria-label="Preview width">' + link('desktop', 'Desktop', !phone) + link('phone', 'Phone', phone) + '</nav></div>' +
    '<div class="preview-stage"><iframe class="' + (phone ? 'phone' : 'desktop') + '" title="' + (phone ? 'Phone' : 'Desktop') +
    ' app preview" sandbox="allow-forms allow-same-origin" src="' + esc(pagePath(app.id, 'home', undefined, appPrefix)) + '"></iframe></div>' +
    (studio ? '<details>' : '<details open>') + '<summary>Blueprint changes</summary>' +
    (diff.entries.length ? '<ul class="diff">' + diff.entries.map(change =>
      '<li><strong>' + esc(change.kind) + ': ' + esc(change.path) + '</strong><div class="values">' +
      beforeAfter('Before', change.before) + beforeAfter('After', change.after) + '</div></li>').join('') + '</ul>' :
      '<p>No changes to review.</p>') +
    (diff.truncated ? '<p>Only the first ' + maxChanges + ' changes are shown.</p>' : '') + '</details></main></body></html>';
}

export function createPreviewWorkspace() {
  // Never share the live registry, assets, storage or effect hooks.
  const registry = createBuiltinRegistry();
  const storage = createMemoryStorage();
  let definitions = { apps: new Map(), errors: [] };
  let current;
  let diff;
  return {
    registry,
    replace(draft, base, fixtures = []) {
      const app = validatedCopy(draft, registry);
      const before = base === undefined ? undefined : validatedCopy(base, registry);
      if (before && before.id !== app.id) throw new Error('Compare drafts with the same app ID.');
      const comparison = compareBlueprints(before ?? {}, app);
      storage.reset();
      seedSampleRecords(app, registry, storage);
      for (const fixture of fixtures) storage.save(fixture.scope, app.id, fixture.collection, fixture.rows);
      current = app;
      diff = comparison;
      definitions = { apps: new Map([[app.id, app]]), errors: [] };
    },
    currentId: () => current?.id,
    current: () => current && structuredClone(current),
    runtime(studioRoutes, authenticate, server) {
      const appPrefix = server ? studioAppPrefix : '';
      const options = {
        registry, storage, getDefinitions: () => definitions, studioRoutes, authenticate, appPrefix,
        reviewPath: server ? studioPreviewPath : previewPath,
        previewReview: (mode, actor) => current && canReadApp(current, actor) ?
          review(current, diff, mode, Boolean(studioRoutes), appPrefix) : null
      };
      return server ? attachAppRuntime(server, options) : createAppServer(options);
    }
  };
}

export function createDraftPreviewServer({ draft, base }) {
  const workspace = createPreviewWorkspace();
  workspace.replace(draft, base);
  return workspace.runtime();
}
