import { canReadApp } from './access.mjs';
import { randomUUID } from 'node:crypto';
import { appPages, pagePath, walkBlocks } from './application.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { validate } from './definition.mjs';
import { esc } from './render.mjs';
import { createAppServer } from './server.mjs';
import { enterDurableState } from './workflow-durable.mjs';

const maxBytes = 128 * 1024;
const maxChanges = 150;
function validatedCopy(input, registry) {
  const raw = JSON.stringify(input);
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxBytes) {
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

const css = 'body{font:1rem/1.5 system-ui,sans-serif;background:#eff4f2;color:#172924;margin:0}main{max-width:78rem;padding:1.5rem;margin:auto}h1{line-height:1.15}p{max-width:72ch}.label{color:#145f51;font-weight:700;text-transform:uppercase;letter-spacing:.09em}nav{display:flex;flex-wrap:wrap;gap:.75rem;margin:1rem 0}a{color:#145f51}nav a{padding:.4rem .8rem;border:1px solid #145f51;border-radius:6px}nav a[aria-current]{background:#145f51;color:white}a:focus-visible,summary:focus-visible,iframe:focus-visible{outline:3px solid #145f51;outline-offset:3px}iframe{display:block;width:100%;height:44rem;max-height:80vh;border:1px solid #6d847d;border-radius:12px;background:white;box-sizing:border-box;margin:auto}iframe.phone{width:min(100%,390px)}details{margin:1rem 0;background:white;padding:1rem;border-radius:12px}summary{font-weight:700;cursor:pointer}.diff{padding:0;list-style:none}.diff li{border-top:1px solid #ccdcda;padding:.65rem 0}.values{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.75rem}.values pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:.25rem 0;padding:.6rem;background:#eff4f2}';
function review(app, diff, mode, studio) {
  const phone = mode === 'phone';
  const link = (value, title, current) =>
    '<a href="?device=' + value + '"' + (current ? ' aria-current="true"' : '') + '>' + title + '</a>';
  const beforeAfter = (title, value) => '<div><strong>' + title + '</strong><pre>' +
    (value === null ? '(not present)' : esc(value)) + '</pre></div>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Draft review | ' + esc(app.title) + '</title><style>' + css + '</style></head><body><main>' +
    (studio ? '<p><a href="/__sintheto/studio">Back to Studio</a></p>' : '') +
    '<p class="label">Sintheto · Draft preview</p><h1>' + esc(app.title) + '</h1>' +
    '<p>Try the workflow with sample data. Records and receipts are simulated in memory and discarded when the preview stops. Nothing is published.</p>' +
    '<nav aria-label="Preview width">' + link('desktop', 'Desktop', !phone) + link('phone', 'Phone', phone) + '</nav>' +
    '<iframe class="' + (phone ? 'phone' : 'desktop') + '" title="' + (phone ? 'Phone' : 'Desktop') +
    ' app preview" sandbox="allow-forms allow-same-origin" src="' + esc(pagePath(app.id, 'home')) + '"></iframe>' +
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
    runtime: (studioRoutes, authenticate) => createAppServer({
      registry, storage, getDefinitions: () => definitions, studioRoutes, authenticate,
      previewReview: (mode, actor) => current && canReadApp(current, actor) ? review(current, diff, mode, Boolean(studioRoutes)) : null
    })
  };
}

export function createDraftPreviewServer({ draft, base }) {
  const workspace = createPreviewWorkspace();
  workspace.replace(draft, base);
  return workspace.runtime();
}
