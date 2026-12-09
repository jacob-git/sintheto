import { lstat, mkdir, open, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { validate } from './definition.mjs';
import { fingerprint } from './fingerprint.mjs';
import { assertBlueprintSize, fail, maxBlueprintBytes, maxBlueprintTotalBytes, maxTranslationLocaleBytes } from './validation.mjs';

export const maxRefDepth = 8;
export const maxAppFiles = 100;

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function assertCleanPath(value, label = 'path') {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new Error('Invalid ' + label + '.');
  }
}

export async function assertSafeInsideRoot(targetPath, canonicalRoot) {
  assertCleanPath(targetPath, 'path');
  const resolvedTarget = resolve(targetPath);
  const rel = relative(canonicalRoot, resolvedTarget);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    throw new Error('Path escapes workspace root: ' + rel);
  }
  const segments = rel ? rel.split(sep).filter(Boolean) : [];
  let cursor = canonicalRoot;
  for (const segment of segments) {
    cursor = join(cursor, segment);
    const info = await lstat(cursor);
    if (info.isSymbolicLink()) {
      throw new Error('Blueprint path cannot traverse or point to a symbolic link: ' + rel);
    }
  }
  const canonicalTarget = await realpath(resolvedTarget);
  if (canonicalTarget !== canonicalRoot && !canonicalTarget.startsWith(canonicalRoot + sep)) {
    throw new Error('Blueprint path resolves outside workspace root.');
  }
  return canonicalTarget;
}

async function readJsonFile(filePath, canonicalRoot, maxBytes = maxBlueprintTotalBytes, sizeLabel = 'definition') {
  const canonicalFile = await assertSafeInsideRoot(filePath, canonicalRoot);
  const info = await lstat(canonicalFile);
  if (!info.isFile()) throw new Error('Blueprint file must be a regular file.');
  if (info.size > maxBytes) {
    fail(sizeLabel + ' exceeds ' + Math.round(maxBytes / 1024) + ' KiB');
  }
  const file = await open(canonicalFile, 'r');
  try {
    const fstat = await file.stat();
    if (!fstat.isFile() || fstat.size > maxBytes) {
      fail(sizeLabel + ' exceeds ' + Math.round(maxBytes / 1024) + ' KiB');
    }
    const raw = await file.readFile();
    if (raw.length > maxBytes) {
      fail(sizeLabel + ' exceeds ' + Math.round(maxBytes / 1024) + ' KiB');
    }
    return { value: JSON.parse(raw.toString('utf8')), canonicalFile };
  } finally {
    await file.close();
  }
}

function validateRefTarget(ref) {
  assertCleanPath(ref, '$ref');
  const trimmed = ref.trim();
  if (trimmed.startsWith('/') || trimmed.includes('\\') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    throw new Error('Blueprint $ref must be a relative local .json path: ' + ref);
  }
  if (!/\.json$/i.test(trimmed)) {
    throw new Error('Blueprint $ref must point to a .json file: ' + ref);
  }
  return trimmed;
}

async function resolveRefs(value, currentDir, canonicalRoot, state, depth = 0) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      out.push(await resolveRefs(item, currentDir, canonicalRoot, state, depth));
    }
    return out;
  }
  if (!isPlainObject(value)) return value;

  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === '$ref' && typeof value.$ref === 'string') {
    if (depth >= maxRefDepth) {
      throw new Error('Blueprint $ref depth exceeds limit (' + maxRefDepth + ').');
    }
    const refPath = validateRefTarget(value.$ref);
    const targetPath = resolve(currentDir, refPath);
    const canonicalTarget = await assertSafeInsideRoot(targetPath, canonicalRoot);
    if (state.stack.has(canonicalTarget)) {
      throw new Error('Circular blueprint $ref detected: ' + value.$ref);
    }
    if (!state.filesRead.has(canonicalTarget)) {
      if (state.filesRead.size >= maxAppFiles) {
        throw new Error('Blueprint exceeds ' + maxAppFiles + ' included files.');
      }
      state.filesRead.add(canonicalTarget);
    }
    state.stack.add(canonicalTarget);
    try {
      const { value: parsed } = await readJsonFile(canonicalTarget, canonicalRoot, maxBlueprintTotalBytes, 'included blueprint fragment');
      return await resolveRefs(parsed, dirname(canonicalTarget), canonicalRoot, state, depth + 1);
    } finally {
      state.stack.delete(canonicalTarget);
    }
  }

  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = await resolveRefs(entry, currentDir, canonicalRoot, state, depth);
  }
  return out;
}

async function readAndResolveFile(filePath, canonicalRoot, state, maxBytes = maxBlueprintTotalBytes, sizeLabel = 'definition') {
  const canonicalTarget = await assertSafeInsideRoot(filePath, canonicalRoot);
  if (!state.filesRead.has(canonicalTarget)) {
    if (state.filesRead.size >= maxAppFiles) {
      throw new Error('Blueprint exceeds ' + maxAppFiles + ' included files.');
    }
    state.filesRead.add(canonicalTarget);
  }
  const { value } = await readJsonFile(canonicalTarget, canonicalRoot, maxBytes, sizeLabel);
  state.stack.add(canonicalTarget);
  try {
    return await resolveRefs(value, dirname(canonicalTarget), canonicalRoot, state, 0);
  } finally {
    state.stack.delete(canonicalTarget);
  }
}

async function listJsonSubdir(subdirPath, canonicalRoot) {
  let info;
  try {
    info = await lstat(subdirPath);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Blueprint section path must be a real directory: ' + subdirPath);
  }
  await assertSafeInsideRoot(subdirPath, canonicalRoot);
  const entries = await readdir(subdirPath, { withFileTypes: true });
  const files = entries
    .filter(entry => !entry.name.startsWith('.') && /\.json$/i.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of files) {
    if (entry.isSymbolicLink() || !entry.isFile()) {
      throw new Error('Blueprint section entries must be regular files: ' + entry.name);
    }
  }
  return files;
}

async function loadBlueprintFolder(folderPath, canonicalRoot, state) {
  const canonicalFolder = await assertSafeInsideRoot(folderPath, canonicalRoot);
  const appMeta = await readAndResolveFile(join(canonicalFolder, 'app.json'), canonicalRoot, state, maxBlueprintTotalBytes, 'definition');
  if (!isPlainObject(appMeta)) fail('app.json must be a map');
  const assembled = structuredClone(appMeta);

  const entityFiles = await listJsonSubdir(join(canonicalFolder, 'entities'), canonicalRoot);
  if (entityFiles.length) {
    if (Object.hasOwn(assembled, 'entities') && !Array.isArray(assembled.entities)) {
      fail('app.entities must be a list of 1 to 100 entries');
    }
    const entities = Array.isArray(assembled.entities) ? [...assembled.entities] : [];
    for (const entry of entityFiles) {
      const entity = await readAndResolveFile(join(canonicalFolder, 'entities', entry.name), canonicalRoot, state, maxBlueprintBytes, 'entities/' + entry.name);
      if (!isPlainObject(entity)) fail('entities/' + entry.name + ' must be a map');
      entities.push(entity);
    }
    assembled.entities = entities;
  }

  const pageFiles = await listJsonSubdir(join(canonicalFolder, 'pages'), canonicalRoot);
  if (pageFiles.length) {
    if (Object.hasOwn(assembled, 'blocks')) {
      fail('Cannot combine app.blocks with pages/ directory');
    }
    if (Object.hasOwn(assembled, 'pages') && !Array.isArray(assembled.pages)) {
      fail('app.pages must be a list of 1 to 100 entries');
    }
    const usesNumericPrefix = pageFiles.some(entry => /^\d+-/.test(entry.name));
    const loadedPages = [];
    for (const entry of pageFiles) {
      const page = await readAndResolveFile(join(canonicalFolder, 'pages', entry.name), canonicalRoot, state, maxBlueprintBytes, 'pages/' + entry.name);
      if (!isPlainObject(page)) fail('pages/' + entry.name + ' must be a map');
      loadedPages.push({ fileName: entry.name, page });
    }
    if (!usesNumericPrefix) {
      const homeIndex = loadedPages.findIndex(item => item.page.id === 'home' || item.fileName.toLowerCase() === 'home.json');
      if (homeIndex > 0) {
        const [homeItem] = loadedPages.splice(homeIndex, 1);
        loadedPages.unshift(homeItem);
      }
    }
    assembled.pages = [...(Array.isArray(assembled.pages) ? assembled.pages : []), ...loadedPages.map(item => item.page)];
  }

  const translationFiles = await listJsonSubdir(join(canonicalFolder, 'translations'), canonicalRoot);
  if (translationFiles.length) {
    if (Object.hasOwn(assembled, 'translations') && !isPlainObject(assembled.translations)) {
      fail('app.translations must map up to 12 locales to dictionaries');
    }
    const translations = Object.hasOwn(assembled, 'translations') ? { ...assembled.translations } : {};
    const seen = new Set(Object.keys(translations).map(locale => locale.toLowerCase()));
    for (const entry of translationFiles) {
      const locale = entry.name.replace(/\.json$/i, '');
      const lower = locale.toLowerCase();
      if (seen.has(lower)) {
        fail('app.translations: invalid or duplicate locale ' + locale);
      }
      seen.add(lower);
      const dict = await readAndResolveFile(
        join(canonicalFolder, 'translations', entry.name),
        canonicalRoot,
        state,
        maxTranslationLocaleBytes,
        'app.translations.' + locale
      );
      if (!isPlainObject(dict)) fail('translations/' + entry.name + ' must be a map');
      translations[locale] = dict;
    }
    assembled.translations = translations;
  }

  const stats = assertBlueprintSize(assembled);
  return {
    definition: assembled,
    layout: 'folder',
    path: canonicalFolder,
    filesRead: [...state.filesRead],
    stats
  };
}

export async function inspectWorkspaceEntries(directory) {
  const dirInfo = await lstat(directory);
  if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) {
    throw new Error('Apps path must be a real directory, not a symbolic link: ' + directory);
  }
  const canonicalRoot = await realpath(directory);
  const rawEntries = await readdir(canonicalRoot, { withFileTypes: true });
  const results = [];
  for (const entry of rawEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isFile() && /\.json$/i.test(entry.name)) {
      results.push({ name: entry.name, kind: 'file', path: join(canonicalRoot, entry.name) });
      continue;
    }
    if (entry.isDirectory()) {
      const folderPath = join(canonicalRoot, entry.name);
      const appFile = join(folderPath, 'app.json');
      const hasManifest = await lstat(appFile).then(() => true, error => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
      if (hasManifest) {
        results.push({ name: entry.name, kind: 'folder', path: folderPath });
      }
    }
  }
  return results;
}

export async function loadBlueprintSource(sourcePath, { rootDir } = {}) {
  assertCleanPath(sourcePath, 'sourcePath');
  const resolvedSource = resolve(sourcePath);
  const sourceInfo = await lstat(resolvedSource);
  if (sourceInfo.isSymbolicLink()) {
    throw new Error('Blueprint path cannot traverse or point to a symbolic link.');
  }
  const isFolder = sourceInfo.isDirectory();
  if (!isFolder && !sourceInfo.isFile()) {
    throw new Error('Blueprint source must be a regular JSON file or app directory.');
  }
  const defaultRoot = isFolder ? resolvedSource : dirname(resolvedSource);
  const rootTarget = rootDir === undefined ? defaultRoot : resolve(rootDir);
  const rootInfo = await lstat(rootTarget);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error('Workspace root must be a real directory, not a symbolic link.');
  }
  const canonicalRoot = await realpath(rootTarget);
  const mappedSource = (resolvedSource === rootTarget || resolvedSource.startsWith(rootTarget + sep))
    ? join(canonicalRoot, relative(rootTarget, resolvedSource))
    : resolvedSource;
  const state = { filesRead: new Set(), stack: new Set() };

  if (isFolder) {
    return await loadBlueprintFolder(mappedSource, canonicalRoot, state);
  }
  const definition = await readAndResolveFile(mappedSource, canonicalRoot, state, maxBlueprintTotalBytes, 'definition');
  const stats = assertBlueprintSize(definition);
  return {
    definition,
    layout: 'file',
    path: await realpath(mappedSource),
    filesRead: [...state.filesRead],
    stats
  };
}

export async function bundleBlueprint(sourcePath, { rootDir, registry } = {}) {
  const loaded = await loadBlueprintSource(sourcePath, { rootDir });
  const app = registry ? validate(structuredClone(loaded.definition), registry) : loaded.definition;
  return {
    app,
    json: JSON.stringify(app, null, 2) + '\n',
    fingerprint: fingerprint(app),
    layout: loaded.layout,
    filesRead: loaded.filesRead,
    stats: loaded.stats
  };
}

async function writeAtomicFile(filePath, content) {
  const tempPath = join(dirname(filePath), '.' + randomUUID() + '.tmp');
  await writeFile(tempPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try {
    await rename(tempPath, filePath);
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}

export async function splitBlueprint(definition, targetDir, { registry, overwrite = false } = {}) {
  assertBlueprintSize(definition);
  const app = registry ? validate(structuredClone(definition), registry) : structuredClone(definition);
  if (!isPlainObject(app)) fail('app must be a map');
  const resolvedDir = resolve(targetDir);
  const existingDir = await lstat(resolvedDir).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existingDir) {
    if (existingDir.isSymbolicLink() || !existingDir.isDirectory()) {
      throw new Error('Target directory cannot be a symbolic link or regular file.');
    }
    const existingApp = await lstat(join(resolvedDir, 'app.json')).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (existingApp && !overwrite) {
      throw new Error('Target directory already contains app.json. Pass --overwrite to replace.');
    }
  } else {
    await mkdir(resolvedDir, { recursive: true, mode: 0o755 });
  }

  const canonicalTarget = await realpath(resolvedDir);
  const canonicalDir = await assertSafeInsideRoot(canonicalTarget, canonicalTarget);
  const files = [];
  const meta = structuredClone(app);
  delete meta.entities;
  delete meta.pages;
  delete meta.translations;

  await writeAtomicFile(join(canonicalDir, 'app.json'), JSON.stringify(meta, null, 2) + '\n');
  files.push('app.json');

  if (Array.isArray(app.entities) && app.entities.length) {
    const entitiesDir = join(canonicalDir, 'entities');
    await mkdir(entitiesDir, { recursive: true, mode: 0o755 });
    const width = Math.max(2, String(app.entities.length).length);
    for (const [index, entity] of app.entities.entries()) {
      const prefix = String(index + 1).padStart(width, '0');
      const rel = join('entities', prefix + '-' + entity.id + '.json');
      await writeAtomicFile(join(canonicalDir, rel), JSON.stringify(entity, null, 2) + '\n');
      files.push(rel);
    }
  }

  if (Array.isArray(app.pages) && app.pages.length) {
    const pagesDir = join(canonicalDir, 'pages');
    await mkdir(pagesDir, { recursive: true, mode: 0o755 });
    const width = Math.max(2, String(app.pages.length).length);
    for (const [index, page] of app.pages.entries()) {
      const prefix = String(index + 1).padStart(width, '0');
      const rel = join('pages', prefix + '-' + page.id + '.json');
      await writeAtomicFile(join(canonicalDir, rel), JSON.stringify(page, null, 2) + '\n');
      files.push(rel);
    }
  }

  if (isPlainObject(app.translations) && Object.keys(app.translations).length) {
    const translationsDir = join(canonicalDir, 'translations');
    await mkdir(translationsDir, { recursive: true, mode: 0o755 });
    for (const [locale, dict] of Object.entries(app.translations)) {
      const rel = join('translations', locale + '.json');
      await writeAtomicFile(join(canonicalDir, rel), JSON.stringify(dict, null, 2) + '\n');
      files.push(rel);
    }
  }

  return {
    appId: app.id,
    directory: canonicalDir,
    files,
    fingerprint: fingerprint(app)
  };
}
