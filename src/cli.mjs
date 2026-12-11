#!/usr/bin/env node
import { resolve } from 'node:path';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { backupStorage, migrateStorage, restoreStorage, MigrationVerificationError } from './storage-snapshot.mjs';
import { createAppServer } from './server.mjs';
import { createLocalAudit } from './audit.mjs';
import { acceptAuthoringResponse, authorBlueprint, createAuthoringRequest } from './authoring.mjs';
import { bundleBlueprint, loadBlueprintSource, splitBlueprint } from './blueprint-files.mjs';
import { createStudioServer, mountShowcaseStudio } from './studio.mjs';
import { isShippedStarterFile, loadStarter, showcaseStarters } from './starter-templates.mjs';
import { loadSampleBlueprints } from './sample-blueprints.mjs';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import { createDraftPreviewServer, createMemoryStorage } from './preview.mjs';
import { targetCatalogByteLimit } from './preview-target.mjs';
import { exportCatalog } from './catalog.mjs';
import { loadApps, validate } from './definition.mjs';
import { fingerprint } from './fingerprint.mjs';
import { createFileStorage } from './storage.mjs';
import { approveRelease, checkRelease, checkRuntimeUpgrade, publishRelease, releaseDefinitions, releaseStatus, rollbackRelease, stageRelease, ReleaseDataError } from './releases.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { mockCatalogPack } from './packs/mock-catalog.mjs';
import { registerPallattuDeck } from './capabilities/pallattu-deck.mjs';
import { registerPallattuChart } from './capabilities/pallattu-chart.mjs';
import { registerPallattuForms } from './capabilities/pallattu-forms.mjs';
import { registerPallattuTable } from './capabilities/pallattu-table.mjs';
import { serveMcpStdio } from './mcp.mjs';

const usage = 'Usage: sintheto serve [apps-directory] [--port 3000] [--data-dir ./.sintheto] [--theme midnight | --theme-file theme.json]\n       sintheto serve --release-dir <directory> [--data-dir ./.sintheto] [--strict-pin]\n       sintheto check-release <draft-directory> --release-dir <directory> --data-dir <directory>\n       sintheto check-upgrade --release-dir <directory> [--data-dir <directory>] [--strict-pin]\n       sintheto publish <draft-directory> --release-dir <directory>\n       sintheto stage <draft-directory> --release-dir <directory>\n       sintheto stage-rollback <release-id> --release-dir <directory> [--strict-pin]\n       sintheto approve <review-id> --release-dir <directory> [--strict-pin]\n       sintheto releases --release-dir <directory>\n       sintheto rollback <release-id> --release-dir <directory> [--strict-pin]\n       sintheto validate [apps-directory]\n       sintheto bundle <app-dir-or-file> [--output <blueprint.json>] [pack flags]\n       sintheto split <blueprint.json> --output <target-app-dir> [--overwrite] [pack flags]\n       sintheto catalog [pack flags]\n       sintheto mcp [--apps-dir <directory>] [pack flags]\n       sintheto preview <draft.json> [--base existing.json] [--port 3001]\n       sintheto studio [--port 3002] [--draft-dir ./drafts]\n       sintheto showcase [--port 3000] [--draft-dir ./drafts]\n       Add --target-catalog <file> [--target-roles <file>] to preview, studio, or showcase for a release target check.\n       Add --rehearse-integrations to preview, studio, or showcase for fictional demo-catalog cases.\n       sintheto draft <goal> [--base existing.json]\n       sintheto author-request <goal> [--base existing.json]\n       sintheto author-apply <response.json> [--base existing.json]\n       Add --pallattu-table to enable the optional Pallattu table pack.\n       Add --mock-catalog to enable the local mock connector.\n       Add --pallattu-charts to enable the optional chart pack.\n       Add --pallattu-deck to enable the optional view-only dashboard pack.\n       Add --pallattu-forms to enable the optional client-enhanced form pack.\n       sintheto backup <snapshot.json> [--data-dir ./.sintheto]\n       sintheto restore <snapshot.json> --data-dir <new-directory>\n       sintheto migrate <snapshot.json> --plan <plan.json> [--target-apps <directory>] (--dry-run | --output <new-snapshot.json> [--expect-digest <digest>])';
async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean' }, 'target-apps': { type: 'string' }, 'expect-digest': { type: 'string' }, base: { type: 'string' }, theme: { type: 'string' }, 'theme-file': { type: 'string' }, plan: { type: 'string' }, output: { type: 'string' }, port: { type: 'string' }, 'data-dir': { type: 'string' }, 'draft-dir': { type: 'string' }, 'apps-dir': { type: 'string' }, 'target-catalog': { type: 'string' }, 'target-roles': { type: 'string' }, 'rehearse-integrations': { type: 'boolean' }, 'release-dir': { type: 'string' }, 'strict-pin': { type: 'boolean' }, overwrite: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, 'pallattu-table': { type: 'boolean' }, 'pallattu-charts': { type: 'boolean' }, 'pallattu-deck': { type: 'boolean' }, 'pallattu-forms': { type: 'boolean' }, 'mock-catalog': { type: 'boolean' } }
  });
  if (values.help) { console.log(usage); return; }
  const [command, input] = positionals;
  if (command !== 'migrate' && ['dry-run', 'target-apps', 'expect-digest'].some(key => values[key] !== undefined)) throw new Error(usage);
  if (values.overwrite !== undefined && command !== 'split') throw new Error(usage);
  if (values['strict-pin'] !== undefined && !['serve', 'check-upgrade', 'rollback', 'stage-rollback', 'approve'].includes(command)) throw new Error(usage);
  if (values['draft-dir'] !== undefined && (!['studio', 'showcase'].includes(command) || !values['draft-dir'].trim())) throw new Error(usage);
  if (values['apps-dir'] !== undefined && (command !== 'mcp' || !values['apps-dir'].trim())) throw new Error(usage);
  const draftDirectory = values['draft-dir'] === undefined ? undefined : resolve(values['draft-dir']);
  const authoring = ['draft', 'author-request', 'author-apply'].includes(command);
  const preview = command === 'preview';
  const releaseCommand = ['publish', 'releases', 'rollback', 'stage', 'stage-rollback', 'approve', 'check-release', 'check-upgrade'].includes(command);
  const releaseDir = values['release-dir'] === undefined ? undefined : resolve(values['release-dir']);
  if (releaseCommand) {
    const strictPinCommands = ['check-upgrade', 'rollback', 'stage-rollback', 'approve'];
    const allowed = [
      'release-dir',
      ...(command === 'releases' ? [] : ['data-dir', 'mock-catalog', 'pallattu-table', 'pallattu-charts', 'pallattu-deck', 'pallattu-forms']),
      ...(strictPinCommands.includes(command) ? ['strict-pin'] : [])
    ];
    const expectedPositionals = command === 'releases' || command === 'check-upgrade' ? 1 : 2;
    if (!releaseDir || positionals.length !== expectedPositionals ||
      Object.keys(values).some(key => !allowed.includes(key))) throw new Error(usage);
    if (command === 'releases') {
      console.log(JSON.stringify(await releaseStatus(releaseDir), null, 2));
      return;
    }
  } else if (releaseDir && (command !== 'serve' || input !== undefined)) throw new Error(usage);
  if (values['strict-pin'] && command === 'serve' && !releaseDir) throw new Error(usage);
  if ((!authoring && !preview && values.base !== undefined) ||
    (authoring && (!input || values.port !== undefined || values['data-dir'] !== undefined))) throw new Error(usage);
  const [preset, themeFile] = [values.theme, values['theme-file']];
  if ((preset !== undefined || themeFile !== undefined) &&
    (command !== 'serve' || (preset !== undefined && themeFile !== undefined))) throw new Error(usage);
  const parsePort = (fallback) => {
    const value = values.port ?? fallback;
    if (!/^\d+$/.test(value) || Number(value) > 65535) throw new Error('Choose a port from 0 to 65535.');
    return Number(value);
  };
  const readInput = async (file, max = 132 * 1024) => {
    const path = resolve(file);
    const info = await stat(path);
    if (!info.isFile() || info.size > max) throw new Error('Input must be a JSON file no larger than ' + Math.round(max / 1024) + ' KiB.');
    const raw = await readFile(path);
    if (raw.length > max) throw new Error('Input exceeded the supported file size.');
    return raw.toString('utf8');
  };
  const targetFlags = ['target-catalog', 'target-roles', 'rehearse-integrations'];
  const rehearseIntegrations = values['rehearse-integrations'];
  if ((targetFlags.some(flag => values[flag] !== undefined) && !['preview', 'studio', 'showcase'].includes(command)) ||
      (values['target-roles'] !== undefined && values['target-catalog'] === undefined)) throw new Error(usage);
  const target = values['target-catalog'] === undefined ? undefined : {
    catalog: JSON.parse(await readInput(values['target-catalog'], targetCatalogByteLimit)),
    roles: values['target-roles'] === undefined ? undefined : JSON.parse(await readInput(values['target-roles'], 8 * 1024))
  };
  if (command === 'showcase') {
    if (input !== undefined || positionals.length !== 1 || Object.keys(values).some(key => !['port', 'draft-dir', ...targetFlags].includes(key))) throw new Error(usage);
    const storage = createMemoryStorage();
    const registry = createBuiltinRegistry();
    const apps = new Map();
    for (const key of showcaseStarters.values()) {
      const { definition, fixtures } = await loadStarter(key);
      const app = validate(definition, registry);
      apps.set(app.id, app);
      for (const { scope, collection, rows } of fixtures) storage.save(scope, app.id, collection, rows);
    }
    const server = createAppServer({ registry, storage, appThemes: flagshipThemes, getDefinitions: () => ({ apps, errors: [] }),
      mountStudio: server => mountShowcaseStudio(server, draftDirectory, target, rehearseIntegrations),
      sharedBlueprints: [...apps.values()] });
    server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
    server.listen(parsePort('3000'), '127.0.0.1', () => {
      console.log('Sintheto showcase: http://127.0.0.1:' + server.address().port + '/');
    });
    return;
  }
  if (command === 'studio') {
    if (input !== undefined || positionals.length !== 1 || Object.keys(values).some(key => !['port', 'draft-dir', ...targetFlags].includes(key))) throw new Error(usage);
    const server = createStudioServer({ draftDirectory, target, rehearseIntegrations });
    server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
    server.listen(parsePort('3002'), '127.0.0.1', () => {
      console.log('Sintheto Studio: http://127.0.0.1:' + server.address().port + '/__sintheto/studio');
    });
    return;
  }
  if (command === 'mcp') {
    const allowed = ['apps-dir', 'mock-catalog', 'pallattu-table', 'pallattu-charts', 'pallattu-deck', 'pallattu-forms'];
    if (input !== undefined || positionals.length !== 1 || Object.keys(values).some(key => !allowed.includes(key))) throw new Error(usage);
    const appsDir = values['apps-dir'] === undefined ? undefined : resolve(values['apps-dir']);
    if (appsDir !== undefined && !(await stat(appsDir).catch(() => null))?.isDirectory()) {
      throw new Error('Apps directory not found: ' + appsDir);
    }
    const registry = createBuiltinRegistry();
    if (values['mock-catalog']) registry.installPack(mockCatalogPack, ['fixtures:read']);
    if (values['pallattu-table']) registerPallattuTable(registry);
    if (values['pallattu-charts']) registerPallattuChart(registry);
    if (values['pallattu-deck']) registerPallattuDeck(registry);
    if (values['pallattu-forms']) registerPallattuForms(registry);
    await serveMcpStdio({ registry, appsDir, rehearseIntegrations: Boolean(values['mock-catalog']) });
    return;
  }
  if (preview) {
    if (!input || positionals.length !== 2 || Object.keys(values).some(key => !['base', 'port', ...targetFlags].includes(key))) throw new Error(usage);
    const draft = JSON.parse(await readInput(input));
    const base = values.base === undefined ? undefined : JSON.parse(await readInput(values.base));
    const appThemes = await isShippedStarterFile(input) && Object.hasOwn(flagshipThemes, draft?.id)
      ? { [draft.id]: flagshipThemes[draft.id] } : undefined;
    const server = createDraftPreviewServer({ draft, base, target, rehearseIntegrations, appThemes });
    server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
    server.listen(parsePort('3001'), '127.0.0.1', () => {
      console.log('Sintheto draft preview: http://127.0.0.1:' + server.address().port + '/__sintheto/preview');
    });
    return;
  }
  if (command === 'bundle' || command === 'split') {
    const allowed = command === 'bundle'
      ? ['output', 'mock-catalog', 'pallattu-table', 'pallattu-charts', 'pallattu-deck', 'pallattu-forms']
      : ['output', 'overwrite', 'mock-catalog', 'pallattu-table', 'pallattu-charts', 'pallattu-deck', 'pallattu-forms'];
    if (!input || positionals.length !== 2 || Object.keys(values).some(key => !allowed.includes(key))) throw new Error(usage);
    const registry = createBuiltinRegistry();
    if (values['mock-catalog']) registry.installPack(mockCatalogPack, ['fixtures:read']);
    if (values['pallattu-table']) registerPallattuTable(registry);
    if (values['pallattu-charts']) registerPallattuChart(registry);
    if (values['pallattu-deck']) registerPallattuDeck(registry);
    if (values['pallattu-forms']) registerPallattuForms(registry);
    if (command === 'bundle') {
      const bundled = await bundleBlueprint(resolve(input), { registry });
      if (values.output !== undefined) {
        if (!values.output.trim()) throw new Error(usage);
        const targetOut = resolve(values.output);
        await writeFile(targetOut, bundled.json, 'utf8');
        console.log('Bundled ' + bundled.app.id + ' (' + bundled.stats.structureBytes + ' B structure, ' +
          bundled.stats.translationBytes + ' B translations) -> ' + targetOut);
      } else {
        process.stdout.write(bundled.json);
      }
      return;
    }
    if (!values.output || !values.output.trim()) throw new Error(usage);
    const { definition } = await loadBlueprintSource(resolve(input));
    const result = await splitBlueprint(definition, resolve(values.output), {
      registry,
      overwrite: Boolean(values.overwrite)
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (['backup', 'restore', 'migrate'].includes(command)) {
    if (!input || positionals.length !== 2 || values.port !== undefined || values['mock-catalog'] || values['pallattu-table'] || values['pallattu-charts'] || values['pallattu-deck'] || values['pallattu-forms']) {
      throw new Error(usage);
    }
    if (command === 'migrate') {
      const dryRun = Boolean(values['dry-run']);
      const expectedDigest = values['expect-digest'];
      if (!values.plan || dryRun === Boolean(values.output) || values['data-dir'] ||
        (expectedDigest !== undefined && (dryRun || !/^[0-9a-f]{64}$/.test(expectedDigest)))) throw new Error(usage);
      let registry, apps;
      if (values['target-apps'] !== undefined) {
        if (!values['target-apps'].trim()) throw new Error(usage);
        registry = createBuiltinRegistry();
        const target = await loadApps(resolve(values['target-apps']), registry);
        if (!target.apps.size || target.errors.length) throw new Error('Migration target validation failed: ' + target.errors.join('; '));
        apps = target.apps;
      }
      const report = migrateStorage(resolve(input), resolve(values.plan), dryRun ? undefined : resolve(values.output),
        { apps, registry, expectedDigest });
      console.log(JSON.stringify(report, null, 2));
      if (report.blocked) process.exitCode = 1;
      return;
    }
    if (values.plan || values.output || (command === 'restore' && !values['data-dir'])) throw new Error(usage);
    const location = resolve(values['data-dir'] ?? './.sintheto');
    const count = command === 'backup' ? backupStorage(location, resolve(input)) : restoreStorage(resolve(input), location);
    console.log((command === 'backup' ? 'Backed up ' : 'Restored ') + count + ' storage file(s).');
    return;
  }
  if ((!authoring && !releaseCommand && !['serve', 'validate', 'catalog'].includes(command)) || positionals.length > 2 || values.plan || values.output) throw new Error(usage);
  const directory = resolve(input ?? './apps');
  if (command === 'catalog' && (input !== undefined || values.port !== undefined || values['data-dir'] !== undefined)) throw new Error(usage);
  if (!authoring && !releaseDir && command !== 'catalog' && !(await stat(directory).catch(() => null))?.isDirectory()) throw new Error('Apps directory not found: ' + directory);
  const registry = createBuiltinRegistry();
  if (values['mock-catalog']) registry.installPack(mockCatalogPack, ['fixtures:read']);
  const assets = new Map([
    ...(values['pallattu-table'] ? registerPallattuTable(registry) : []),
    ...(values['pallattu-charts'] ? registerPallattuChart(registry) : []),
    ...(values['pallattu-deck'] ? registerPallattuDeck(registry) : []),
    ...(values['pallattu-forms'] ? registerPallattuForms(registry) : [])
  ]);
  if (releaseCommand) {
    const recordDir = values['data-dir'];
    if (command === 'check-release' && recordDir === undefined) throw new Error(usage);
    if (recordDir !== undefined && (!recordDir.trim() || !(await stat(resolve(recordDir)).catch(() => null))?.isDirectory())) {
      throw new Error('Choose an existing record directory for the release data check.');
    }
    const path = recordDir === undefined ? undefined : await realpath(resolve(recordDir));
    const storage = path === undefined ? undefined : {
      ...createFileStorage(path, { readOnly: true, maxRows: 50_000, maxBytes: 16 * 1024 * 1024 }),
      releaseIdentity: fingerprint(path)
    };
    const strictPin = Boolean(values['strict-pin']);
    const settings = { directory: releaseDir, registry, storage, strictPin };
    if (command === 'check-upgrade') {
      const report = await checkRuntimeUpgrade(settings);
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) process.exitCode = 1;
      return;
    }
    if (command === 'check-release') {
      const report = await checkRelease({ ...settings, drafts: directory });
      console.log(JSON.stringify(report, null, 2));
      if (report.issues || !report.contractCompatible) process.exitCode = 1;
      return;
    }
    if (command === 'stage' || command === 'stage-rollback') {
      const review = await stageRelease({ ...settings, ...(command === 'stage' ? { drafts: directory } : { rollbackId: input }) });
      console.log(JSON.stringify(review, null, 2));
      return;
    }
    const active = command === 'approve' ? await approveRelease({ ...settings, reviewId: input }) :
      command === 'publish' ? await publishRelease({ ...settings, drafts: directory }) : await rollbackRelease({ ...settings, id: input });
    console.log('Active release: ' + active);
    return;
  }
  if (authoring) {
    const existing = values.base === undefined ? undefined : JSON.parse(await readInput(values.base));
    if (command === 'author-request') {
      console.log(JSON.stringify(createAuthoringRequest({ goal: input, existing, registry }), null, 2));
      return;
    }
    const result = command === 'draft' ? await authorBlueprint({ goal: input, existing, registry })
      : acceptAuthoringResponse({ response: await readInput(input), existing, registry });
    if (result.kind === 'unsupported') { console.error('Unsupported: ' + result.reason); process.exitCode = 2; return; }
    console.log(JSON.stringify(result.definition, null, 2));
    return;
  }
  if (command === 'catalog') { console.log(JSON.stringify(exportCatalog(registry), null, 2)); return; }
  if (command === 'validate') {
    if (values.port !== undefined || values['data-dir'] !== undefined) throw new Error(usage);
    const { apps, errors } = await loadApps(directory, registry);
    if (errors.length) {
      for (const error of errors) console.error(error);
      process.exitCode = 1;
    } else if (!apps.size) {
      throw new Error('No JSON app definitions found in ' + directory);
    } else {
      console.log('Validated ' + apps.size + ' app definition' + (apps.size === 1 ? '' : 's') + '.');
    }
    return;
  }
  const dataDirectory = resolve(values['data-dir'] ?? './.sintheto');
  const theme = themeFile === undefined ? preset : JSON.parse(await readFile(resolve(themeFile), 'utf8'));
  const canonicalData = releaseDir ? await realpath(dataDirectory).catch(error => {
    if (error.code === 'ENOENT') return dataDirectory;
    throw error;
  }) : undefined;
  const getDefinitions = releaseDir ? releaseDefinitions({
    directory: releaseDir, registry, recordStore: fingerprint(canonicalData), strictPin: Boolean(values['strict-pin'])
  }) : undefined;
  if (getDefinitions) await getDefinitions();
  const sharedBlueprints = releaseDir ? [] : await loadSampleBlueprints(directory);
  const appThemes = theme === undefined ? Object.fromEntries(sharedBlueprints
    .filter(app => Object.hasOwn(flagshipThemes, app.id))
    .map(app => [app.id, flagshipThemes[app.id]])) : undefined;
  const server = createAppServer({ directory, dataDirectory, registry, assets, theme, appThemes, getDefinitions,
    sharedBlueprints,
    writeAudit: releaseDir ? createLocalAudit(dataDirectory) : undefined });
  server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
  server.listen(parsePort('3000'), '127.0.0.1', () => {
    console.log('Sintheto is running at http://127.0.0.1:' + server.address().port);
  });
}
run().catch(error => {
  console.error('Sintheto:', error.message);
  if (error instanceof ReleaseDataError || error instanceof MigrationVerificationError) console.error(JSON.stringify(error.report, null, 2));
  process.exitCode = 1;
});
