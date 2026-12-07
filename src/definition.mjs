import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { validateAppAccess, validateAccessLinks } from './access.mjs';
import { fail, id, list, maxBlueprintBytes, shape, text } from './validation.mjs';

import { validateTranslations } from './localization.mjs';
import { validateSelections } from './page-state.mjs';
import { validateEntities } from './entities.mjs';
import { appPages, walkBlocks } from './application.mjs';

export function validate(app, registry) {
  shape(app, ['version', 'id', 'title', 'blocks', 'pages', 'entities', 'translations', 'presentation', 'access'], 'app');
  if (Object.hasOwn(app, 'presentation') && !['workspace', 'editorial'].includes(app.presentation)) fail('app.presentation must be workspace or editorial');
  if (app.version !== 1) fail('version must be 1', { path: 'app.version', code: 'unsupported-version' });
  id(app.id, 'app.id'); text(app.title, 'app.title');
  const hasPages = Object.hasOwn(app, 'pages');
  if (Object.hasOwn(app, 'blocks') === hasPages) fail('app must have either blocks or pages');
  if (hasPages) list(app.pages, 'app.pages');
  if (Object.hasOwn(app, 'translations')) validateTranslations(app.translations);
  validateAppAccess(app);
  const entities = validateEntities(app);
  const actionIds = new Set();
  const workflows = new Map();
  const pages = new Map();
  const links = [];
  let blockCount = 0;
  for (const [i, page] of appPages(app).entries()) {
    const at = hasPages ? 'pages[' + i + ']' : 'app';
    shape(page, ['id', 'title', 'blocks', 'recordSource', 'selections'], at);
    id(page.id, at + '.id'); text(page.title, at + '.title');
    if (pages.has(page.id)) fail(at + ': duplicate page id');
    pages.set(page.id, page);
    if (Object.hasOwn(page, 'recordSource')) {
      id(page.recordSource, at + '.recordSource');
      if (page.id === 'home') fail(at + ': home cannot be a record page');
    }
    const selections = validateSelections(page, entities, at);
    list(page.blocks, at + '.blocks');
    const contentIndexIds = new Set();
    for (const { block, capability, at: blockAt } of walkBlocks(page.blocks, registry, hasPages ? at + '.blocks' : 'blocks')) {
      if (++blockCount > 500) fail('app exceeds 500 blocks');
      capability.validate(block, blockAt);
      if (block.type === 'content-index') {
        if (contentIndexIds.has(block.id)) fail(blockAt + ': duplicate content index ID on this page');
        contentIndexIds.add(block.id);
      }
      if (capability.action || capability.tick) {
        if (page.recordSource) fail(blockAt + ': action blocks must be on regular pages');
        id(block.id, blockAt + '.id');
        if (actionIds.has(block.id)) fail(blockAt + ': duplicate action block id');
        actionIds.add(block.id);
      }
      if (block.type === 'workflow') {
        if (app.access && !block.access) fail(blockAt + ': protected apps require an explicit workflow access policy');
        validateAccessLinks(block, app, blockAt);
        workflows.set(block.id, block);
      }
      if (capability.validateLinks) links.push({ block, capability, page, selections, at: blockAt });
    }
  }
  if (!pages.has('home')) fail('app.pages requires a home page');
  for (const page of pages.values()) {
    if (page.recordSource && !workflows.has(page.recordSource)) fail('unknown recordSource on page ' + page.id);
  }
  for (const { block, capability, page, selections, at } of links) capability.validateLinks(block, { page, pages, workflows, entities, selections, registry, at });
  return app;
}

export class DefinitionLimitError extends Error {
  constructor() { super('This workspace has reached its definition limit.'); }
}

export async function loadApps(directory, registry, { maxFiles = Infinity, registryForApp = () => registry } = {}) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter(entry => entry.isFile() && /\.json$/i.test(entry.name));
  if (files.length > maxFiles) throw new DefinitionLimitError();
  const groups = new Map();
  const errors = [];
  for (const entry of files.sort((a, b) => a.name.localeCompare(b.name))) {
    try {
      const data = await readFile(join(directory, entry.name));
      if (data.length > maxBlueprintBytes) fail('definition exceeds 128 KiB');
      const candidate = JSON.parse(data.toString('utf8'));
      const app = validate(candidate, registryForApp(candidate?.id));
      if (!groups.has(app.id)) groups.set(app.id, []);
      groups.get(app.id).push(app);
    } catch (error) {
      errors.push(entry.name + ': ' + error.message);
    }
  }
  const apps = new Map();
  for (const [key, definitions] of groups) {
    if (definitions.length === 1) apps.set(key, definitions[0]);
    else errors.push('Duplicate app id: ' + key);
  }
  return { apps, errors };
}
