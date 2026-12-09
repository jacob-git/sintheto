import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  bundleBlueprint,
  createBuiltinRegistry,
  loadApps,
  loadBlueprintSource,
  splitBlueprint
} from '../src/index.mjs';
import { fingerprint } from '../src/fingerprint.mjs';
import { editStructure, structurePage, structureSection } from '../src/studio-structure.mjs';
import { assertBlueprintSize } from '../src/validation.mjs';

const cli = (...args) => spawnSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });

test('splitBlueprint -> loadApps -> bundleBlueprint roundtrips Northline with identical fingerprint', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-modular-roundtrip-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const appsWorkspace = join(root, 'apps');
  const artifacts = join(root, 'out');
  await mkdir(appsWorkspace);
  await mkdir(artifacts);

  const registry = createBuiltinRegistry();
  const northlineRaw = await readFile('apps/northline.json', 'utf8');
  const northline = JSON.parse(northlineRaw);
  const originalFingerprint = fingerprint(northline);

  const folder = join(appsWorkspace, 'northline');
  const split = await splitBlueprint(northline, folder, { registry });
  assert.equal(split.appId, 'northline');
  assert.equal(split.fingerprint, originalFingerprint);
  assert.ok(split.files.includes('app.json'));
  assert.ok(split.files.some(f => f.startsWith('pages/')));

  const assetRegister = JSON.parse(await readFile('examples/templates/asset-register.json', 'utf8'));
  const entitySplit = await splitBlueprint(assetRegister, join(appsWorkspace, 'asset-register'), { registry });
  assert.ok(entitySplit.files.some(f => f.startsWith('entities/')));
  assert.ok(entitySplit.files.some(f => f.startsWith('pages/')));
  assert.equal((await bundleBlueprint(join(appsWorkspace, 'asset-register'), { registry })).fingerprint, fingerprint(assetRegister));

  const { apps, errors } = await loadApps(appsWorkspace, registry);
  assert.deepEqual(errors, []);
  assert.equal(fingerprint(apps.get('northline')), originalFingerprint);

  const bundleOut = join(artifacts, 'bundled-northline.json');
  const bundledCli = cli('bundle', folder, '--output', bundleOut);
  assert.equal(bundledCli.status, 0, bundledCli.stderr);
  assert.match(bundledCli.stdout, /Bundled northline/);

  const bundledJson = JSON.parse(await readFile(bundleOut, 'utf8'));
  assert.equal(fingerprint(bundledJson), originalFingerprint);

  const splitCliDir = join(artifacts, 'cli-split');
  const splitCli = cli('split', 'apps/northline.json', '--output', splitCliDir);
  assert.equal(splitCli.status, 0, splitCli.stderr);
  assert.equal((await bundleBlueprint(splitCliDir, { registry })).fingerprint, originalFingerprint);

  // Validate and publish folder-per-app workspace via CLI.
  const validCli = cli('validate', appsWorkspace);
  assert.equal(validCli.status, 0, validCli.stderr);
  assert.match(validCli.stdout, /Validated 2 app definitions/);

  const releaseDir = join(artifacts, 'releases');
  const publish = cli('publish', appsWorkspace, '--release-dir', releaseDir);
  assert.equal(publish.status, 0, publish.stderr);
  assert.match(publish.stdout, /Active release: [a-f0-9]{64}/);
});

test('folder blueprints assemble unprefixed home first, resolve local $ref includes, and enforce root confinement', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-refs-'));
  const outsideFile = join(root, '..', 'outside-' + Date.now() + '.json');
  t.after(async () => {
    await rm(outsideFile, { force: true });
    await rm(root, { recursive: true, force: true });
  });

  const sharedDir = join(root, '_shared');
  const appDir = join(root, 'desk');
  await mkdir(sharedDir, { recursive: true });
  await mkdir(join(appDir, 'entities'), { recursive: true });
  await mkdir(join(appDir, 'pages'), { recursive: true });
  await mkdir(join(appDir, 'translations'), { recursive: true });

  await writeFile(join(sharedDir, 'item-fields.json'), JSON.stringify([
    { id: 'name', label: 'Item name', type: 'text', required: true }
  ]));
  await writeFile(join(appDir, 'app.json'), JSON.stringify({
    version: 1,
    id: 'desk',
    title: 'Modular Desk'
  }));
  await writeFile(join(appDir, 'entities', 'items.json'), JSON.stringify({
    id: 'items',
    label: 'Items',
    fields: { $ref: '../../_shared/item-fields.json' }
  }));
  // Unprefixed files: about.json sorts before home.json, yet home must end up first.
  await writeFile(join(appDir, 'pages', 'about.json'), JSON.stringify({
    id: 'about',
    title: 'About',
    blocks: [{ type: 'text', heading: 'About', body: 'Modular blueprint info.' }]
  }));
  await writeFile(join(appDir, 'pages', 'home.json'), JSON.stringify({
    id: 'home',
    title: 'Home',
    blocks: [{ type: 'entity-form', id: 'add-item', heading: 'Add item', entity: 'items' }]
  }));
  await writeFile(join(appDir, 'translations', 'es.json'), JSON.stringify({
    'Modular Desk': 'Escritorio Modular'
  }));

  const registry = createBuiltinRegistry();
  const { apps, errors } = await loadApps(root, registry);
  assert.deepEqual(errors, []);
  const loaded = apps.get('desk');
  assert.ok(loaded);
  assert.deepEqual(loaded.pages.map(p => p.id), ['home', 'about']);
  assert.equal(loaded.entities[0].fields[0].id, 'name');
  assert.equal(loaded.translations.es['Modular Desk'], 'Escritorio Modular');

  // Circular $ref is rejected.
  await writeFile(join(sharedDir, 'cycle-a.json'), JSON.stringify({ $ref: './cycle-b.json' }));
  await writeFile(join(sharedDir, 'cycle-b.json'), JSON.stringify({ $ref: './cycle-a.json' }));
  await writeFile(join(appDir, 'entities', 'broken.json'), JSON.stringify({ $ref: '../../_shared/cycle-a.json' }));
  const cycleLoad = await loadApps(root, registry);
  assert.match(cycleLoad.errors.join('\n'), /Circular blueprint \$ref/);
  await rm(join(appDir, 'entities', 'broken.json'));

  // Traversal outside workspace root is rejected.
  await writeFile(outsideFile, JSON.stringify({ id: 'bad', label: 'Bad', fields: [] }));
  await writeFile(join(appDir, 'entities', 'escape.json'), JSON.stringify({ $ref: '../../../' + outsideFile.split('/').at(-1) }));
  const escapeLoad = await loadApps(root, registry);
  assert.match(escapeLoad.errors.join('\n'), /escapes workspace root/);
  await rm(join(appDir, 'entities', 'escape.json'));

  // Symlinked section file is rejected.
  await symlink(join(sharedDir, 'item-fields.json'), join(appDir, 'translations', 'fr.json'));
  const symlinkLoad = await loadApps(root, registry);
  assert.match(symlinkLoad.errors.join('\n'), /regular files/);
  await rm(join(appDir, 'translations', 'fr.json'));

  // Duplicate locale between app.json and translations/ is rejected.
  await writeFile(join(appDir, 'app.json'), JSON.stringify({
    version: 1,
    id: 'desk',
    title: 'Modular Desk',
    translations: { es: { Home: 'Inicio' } }
  }));
  const dupLocale = await loadApps(root, registry);
  assert.match(dupLocale.errors.join('\n'), /duplicate locale/i);
});

test('translation budgets decouple from the 128 KiB structural limit while capping oversized structure or locales', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-budgets-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const bigDict = prefix => Object.fromEntries(
    Array.from({ length: 400 }, (_, i) => [prefix + '-key-' + i, prefix + ' ' + 'x'.repeat(240)])
  );
  const app = {
    version: 1,
    id: 'multilingual-desk',
    title: 'Multilingual Desk',
    blocks: [{ type: 'text', heading: 'Welcome', body: 'Hello' }],
    translations: {
      es: bigDict('es'),
      fr: bigDict('fr'),
      de: bigDict('de')
    }
  };
  const file = join(root, 'multilingual-desk.json');
  await writeFile(file, JSON.stringify(app));
  assert.ok(Buffer.byteLength(JSON.stringify(app)) > 250 * 1024);

  const registry = createBuiltinRegistry();
  const { apps, errors } = await loadApps(root, registry);
  assert.deepEqual(errors, []);
  assert.ok(apps.has('multilingual-desk'));
  const stats = assertBlueprintSize(apps.get('multilingual-desk'));
  assert.ok(stats.structureBytes < 128 * 1024);
  assert.ok(stats.translationBytes > 200 * 1024);

  const loaded = await loadBlueprintSource(file);
  assert.equal(loaded.layout, 'file');

  // Oversized core structure (>128 KiB) still fails.
  const hugeBlocks = Array.from({ length: 45 }, (_, i) => ({
    type: 'text',
    heading: 'Section ' + i,
    body: 'b'.repeat(3500)
  }));
  assert.throws(() => assertBlueprintSize({ version: 1, id: 'huge', title: 'Huge', blocks: hugeBlocks }), /128 KiB/);

  // Oversized single locale (>128 KiB) fails.
  assert.throws(() => assertBlueprintSize({
    version: 1,
    id: 'big-locale',
    title: 'Big Locale',
    blocks: [{ type: 'text', heading: 'Hi', body: 'Hello' }],
    translations: { es: { huge: 'y'.repeat(130 * 1024) } }
  }), /translations\.es exceeds 128 KiB/);

  // Oversized total translations (>512 KiB) fails.
  const sixLocales = Object.fromEntries(
    ['es', 'fr', 'de', 'it', 'pt', 'ja'].map(loc => [loc, bigDict(loc)])
  );
  assert.throws(() => assertBlueprintSize({
    version: 1,
    id: 'huge-i18n',
    title: 'Huge i18n',
    blocks: [{ type: 'text', heading: 'Hi', body: 'Hello' }],
    translations: sixLocales
  }), /translations exceed 512 KiB/);
});

test('Studio structure editor Translations tab adds, edits, and removes localized copy cleanly', () => {
  const draft = {
    version: 1,
    id: 'studio-i18n',
    title: 'Studio Desk',
    blocks: [{ type: 'text', heading: 'Welcome', body: 'Start here.' }]
  };
  assert.equal(structureSection('translations'), 'translations');

  const notice1 = editStructure(draft, new URLSearchParams({
    command: 'add-locale',
    locale: 'es',
    key: 'Welcome',
    value: 'Bienvenido'
  }));
  assert.match(notice1, /Added translation locale es/);
  assert.equal(draft.translations.es.Welcome, 'Bienvenido');

  const notice2 = editStructure(draft, new URLSearchParams({
    command: 'set-translation',
    locale: 'es',
    key: 'Welcome',
    value: 'Bienvenida'
  }));
  assert.match(notice2, /Saved translation in es/);
  assert.equal(draft.translations.es.Welcome, 'Bienvenida');

  const html = structurePage(draft, {
    section: 'translations',
    revision: 'rev-1',
    notice: notice2,
    canUndo: false
  });
  assert.match(html, /Configured locales/);
  assert.match(html, /Bienvenida/);

  const notice3 = editStructure(draft, new URLSearchParams({
    command: 'remove-translation',
    locale: 'es',
    key: 'Welcome'
  }));
  assert.match(notice3, /Removed translation from es/);
  assert.equal(draft.translations, undefined);
});
