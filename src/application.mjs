import { fail } from './validation.mjs';

// Treat an existing single-page app as a home page without changing its URL.
export const appPages = app => app.pages ?? [{ id: 'home', title: app.title, blocks: app.blocks }];

export function indexedContent(page) {
  if (!page || page.recordSource) return [];
  return page.blocks.filter(block => block.type === 'content-page')
    .flatMap(block => [block, ...(block.sections ?? [])])
    .map(({ heading, body }) => ({ heading, body }));
}

export function* walkBlocks(blocks, registry, parent = 'blocks', depth = 0) {
  if (depth > 8) throw new Error(parent + ': layout nesting exceeds 8 levels');
  for (const [i, block] of blocks.entries()) {
    const at = parent + '[' + i + ']';
    const capability = registry.get(block?.type);
    if (!capability) fail(at + ': unsupported block type', {
      path: at + '.type', code: 'unsupported-capability', capability: typeof block?.type === 'string' ? block.type : undefined
    });
    yield { block, capability, at };
    if (capability.children) yield* walkBlocks(capability.children(block), registry, at + '.blocks', depth + 1);
  }
}

export const studioPath = '/__sintheto/studio';
export const handoffPath = studioPath + '/handoff';
export const remixStarterPath = id => handoffPath + '?starter=' + encodeURIComponent(id);
export const previewPath = '/__sintheto/preview';
export const getStartedPath = '/__sintheto/get-started';
export const studioPreviewPath = studioPath + '/preview';
export const studioAppPrefix = studioPath + '/apps';

export function pagePath(appId, pageId, recordId, appPrefix = '') {
  const base = appPrefix + '/' + appId + (pageId === 'home' ? '' : '/' + pageId);
  return recordId === undefined ? base : base + '/' + encodeURIComponent(recordId);
}

export function appAction(app, registry, blockId) {
  for (const page of appPages(app)) {
    for (const entry of walkBlocks(page.blocks, registry)) {
      if (entry.block.id === blockId && entry.capability.action) return { ...entry, page };
    }
  }
  return undefined;
}
