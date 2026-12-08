#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { link, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { backupStorage, migrateStorage, restoreStorage, MigrationVerificationError } from './storage-snapshot.mjs';
import { createAppServer } from './server.mjs';
import { createLocalAudit, readLocalAuditEvent } from './audit.mjs';
import { acceptAuthoringResponse, authorBlueprint, createAuthoringRequest } from './authoring.mjs';
import { createStudioServer, mountShowcaseStudio } from './studio.mjs';
import { loadStarter, showcaseStarters } from './starter-templates.mjs';
import { loadSampleBlueprints } from './sample-blueprints.mjs';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import { createDraftPreviewServer, createMemoryStorage } from './preview.mjs';
import { targetCatalogByteLimit } from './preview-target.mjs';
import { exportCatalog } from './catalog.mjs';
import { loadApps, validate } from './definition.mjs';
import { fingerprint } from './fingerprint.mjs';
import { createFileStorage } from './storage.mjs';
import { entityMaintenanceLimits, maintainEntityRecord } from './entity-lifecycle.mjs';
import { applyEntityCsv, exportEntityCsv, maxEntityCsvBytes, previewEntityCsv } from './entity-csv.mjs';
import { approveRelease, checkRelease, publishRelease, releaseDefinitions, releaseStatus, rollbackRelease, stageRelease, traceReleaseAction, ReleaseDataError } from './releases.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { mockCatalogPack } from './packs/mock-catalog.mjs';
import { registerPallattuDeck } from './capabilities/pallattu-deck.mjs';
import { registerPallattuChart } from './capabilities/pallattu-chart.mjs';
import { registerPallattuTable } from './capabilities/pallattu-table.mjs';

const usage = 'Usage: sintheto serve [apps-directory] [--port 3000] [--data-dir ./.sintheto] [--theme midnight | --theme-file theme.json]\n       sintheto serve --release-dir <directory> [--data-dir ./.sintheto]\n       sintheto check-release <draft-directory> --release-dir <directory> --data-dir <directory>\n       sintheto publish <draft-directory> --release-dir <directory>\n       sintheto stage <draft-directory> --release-dir <directory>\n       sintheto stage-rollback <release-id> --release-dir <directory>\n       sintheto approve <review-id> --release-dir <directory>\n       sintheto releases --release-dir <directory>\n       sintheto trace-action <event-id> --release-dir <directory> --data-dir <directory>\n       sintheto rollback <release-id> --release-dir <directory>\n       sintheto validate [apps-directory]\n       sintheto catalog [pack flags]\n       sintheto preview <draft.json> [--base existing.json] [--port 3001]\n       sintheto studio [--port 3002] [--draft-dir ./drafts]\n       sintheto showcase [--port 3000] [--draft-dir ./drafts]\n       Add --target-catalog <file> [--target-roles <file>] to preview, studio, or showcase for a release target check.\n       Add --rehearse-integrations to preview, studio, or showcase for fictional demo-catalog cases.\n       sintheto draft <goal> [--base existing.json]\n       sintheto author-request <goal> [--base existing.json]\n       sintheto author-apply <response.json> [--base existing.json]\n       Add --pallattu-table to enable the optional Pallattu table pack.\n       Add --mock-catalog to enable the local mock connector.\n       Add --pallattu-charts to enable the optional chart pack.\n       Add --pallattu-deck to enable the optional view-only dashboard pack.\n       sintheto backup <snapshot.json> [--data-dir ./.sintheto]\n       sintheto restore <snapshot.json> --data-dir <new-directory>\n       sintheto migrate <snapshot.json> --plan <plan.json> [--target-apps <directory>] (--dry-run | --output <new-snapshot.json> [--expect-digest <digest>])\n       sintheto entity-archive <app.json> <entity-id> <record-id> --data-dir <directory> (--dry-run | --expect-digest <digest>)\n       sintheto entity-restore <app.json> <entity-id> <record-id> --data-dir <directory> (--dry-run | --expect-digest <digest>)\n       sintheto entity-import <app.json> <entity-id> <records.csv> --data-dir <directory> (--dry-run | --expect-digest <digest> [--accept-valid])\n       sintheto entity-export <app.json> <entity-id> --data-dir <directory> --output <records.csv> [--raw-for-import]';
async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { 'raw-for-import': { type: 'boolean' }, 'accept-valid': { type: 'boolean' }, 'dry-run': { type: 'boolean' }, 'target-apps': { type: 'string' }, 'expect-digest': { type: 'string' }, base: { type: 'string' }, theme: { type: 'string' }, 'theme-file': { type: 'string' }, plan: { type: 'string' }, output: { type: 'string' }, port: { type: 'string' }, 'data-dir': { type: 'string' }, 'draft-dir': { type: 'string' }, 'target-catalog': { type: 'string' }, 'target-roles': { type: 'string' }, 'rehearse-integrations': { type: 'boolean' }, 'release-dir': { type: 'string' }, help: { type: 'boolean', short: 'h' }, 'pallattu-table': { type: 'boolean' }, 'pallattu-charts': { type: 'boolean' }, 'pallattu-deck': { type: 'boolean' }, 'mock-catalog': { type: 'boolean' } }
  });
  if (values.help) { console.log(usage); return; }
  const [command, input] = positionals;
  const entityMaintenance = ['entity-archive', 'entity-restore'].includes(command);
  const csvImport = command === 'entity-import';
  const csvExport = command === 'entity-export';
  if (!csvExport && values['raw-for-import'] !== undefined ||
    !csvImport && values['accept-valid'] !== undefined ||
    command !== 'migrate' && values['target-apps'] !== undefined ||
    command !== 'migrate' && !entityMaintenance && !csvImport && ['dry-run', 'expect-digest'].some(key => values[key] !== undefined)) throw new Error(usage);
  if (values['draft-dir'] !== undefined && (!['studio', 'showcase'].includes(command) || !values['draft-dir'].trim())) throw new Error(usage);
  const draftDirectory = values['draft-dir'] === undefined ? undefined : resolve(values['draft-dir']);
  const authoring = ['draft', 'author-request', 'author-apply'].includes(command);
  const preview = command === 'preview';
  const releaseCommand = ['publish', 'releases', 'rollback', 'stage', 'stage-rollback', 'approve', 'check-release'].includes(command);
  const releaseDir = values['release-dir'] === undefined ? undefined : resolve(values['release-dir']);
  if (command === 'trace-action') {
    if (!releaseDir || !values['data-dir']?.trim() || positionals.length !== 2 ||
        Object.keys(values).some(key => !['release-dir', 'data-dir'].includes(key))) throw new Error(usage);
    const event = await readLocalAuditEvent(resolve(values['data-dir']), input);
    console.log(JSON.stringify(await traceReleaseAction(releaseDir, event), null, 2));
    return;
  }
  if (releaseCommand) {
    const allowed = ['release-dir', ...(command === 'releases' ? [] : ['data-dir', 'mock-catalog', 'pallattu-table', 'pallattu-charts', 'pallattu-deck'])];
    if (!releaseDir || positionals.length !== (command === 'releases' ? 1 : 2) ||
      Object.keys(values).some(key => !allowed.includes(key))) throw new Error(usage);
    if (command === 'releases') {
      console.log(JSON.stringify(await releaseStatus(releaseDir), null, 2));
      return;
    }
  } else if (releaseDir && (command !== 'serve' || input !== undefined)) throw new Error(usage);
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
  if (preview) {
    if (!input || positionals.length !== 2 || Object.keys(values).some(key => !['base', 'port', ...targetFlags].includes(key))) throw new Error(usage);
    const draft = JSON.parse(await readInput(input));
    const base = values.base === undefined ? undefined : JSON.parse(await readInput(values.base));
    const server = createDraftPreviewServer({ draft, base, target, rehearseIntegrations });
    server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
    server.listen(parsePort('3001'), '127.0.0.1', () => {
      console.log('Sintheto draft preview: http://127.0.0.1:' + server.address().port + '/__sintheto/preview');
    });
    return;
  }
  if (csvExport) {
    if (positionals.length !== 3 || !values['data-dir']?.trim() || !values.output?.trim() ||
      Object.keys(values).some(key => !['data-dir', 'output', 'raw-for-import'].includes(key))) throw new Error(usage);
    const path = await realpath(resolve(values['data-dir']));
    if (!(await stat(path)).isDirectory()) throw new Error('Choose an existing entity storage directory.');
    const app = validate(JSON.parse(await readInput(input)), createBuiltinRegistry());
    const storage = createFileStorage(path, { ...entityMaintenanceLimits, readOnly: true });
    const entityId = positionals[2], rawForImport = values['raw-for-import'] ?? false;
    const { csv, rows } = exportEntityCsv({ app, entityId, storage, rawForImport });
    const output = resolve(values.output);
    const temp = join(dirname(output), '.sintheto-csv-' + randomUUID() + '.tmp');
    try {
      await writeFile(temp, csv, { flag: 'wx', mode: 0o600 });
      await link(temp, output);
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('Choose a new CSV output file; existing files are not overwritten.');
      throw error;
    } finally {
      try { await unlink(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    console.log(JSON.stringify({ app: app.id, entity: entityId, rows, rawForImport }, null, 2));
    return;
  }
  if (csvImport) {
    const expectedDigest = values['expect-digest'];
    if (positionals.length !== 4 || !values['data-dir']?.trim() ||
      Boolean(values['dry-run']) === Boolean(expectedDigest) ||
      (expectedDigest !== undefined && !/^[0-9a-f]{64}$/.test(expectedDigest)) ||
      (values['accept-valid'] !== undefined && !expectedDigest) ||
      Object.keys(values).some(key => !['data-dir', 'dry-run', 'expect-digest', 'accept-valid'].includes(key))) throw new Error(usage);
    const path = await realpath(resolve(values['data-dir']));
    if (!(await stat(path)).isDirectory()) throw new Error('Choose an existing entity storage directory.');
    const file = resolve(positionals[3]);
    const info = await stat(file);
    if (!info.isFile() || info.size > maxEntityCsvBytes) throw new Error('CSV must be a file of at most 2 MiB.');
    const bytes = await readFile(file);
    if (bytes.length > maxEntityCsvBytes) throw new Error('CSV must be a file of at most 2 MiB.');
    const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const app = validate(JSON.parse(await readInput(input)), createBuiltinRegistry());
    const reader = createFileStorage(path, { ...entityMaintenanceLimits, readOnly: true });
    const storage = {
      read: reader.read,
      save: (...args) => createFileStorage(path, entityMaintenanceLimits).save(...args)
    };
    const options = { app, entityId: positionals[2], csv, storage, scope: path };
    const report = expectedDigest ? applyEntityCsv({ ...options, expectedDigest, acceptValid: values['accept-valid'] }) :
      previewEntityCsv(options);
    console.log(JSON.stringify(report, null, 2));
    if (expectedDigest ? report.blocked || (!report.imported && report.rejected) : report.rejected) process.exitCode = 1;
    return;
  }
  if (entityMaintenance) {
    const expectedDigest = values['expect-digest'];
    if (positionals.length !== 4 || !values['data-dir']?.trim() ||
      Boolean(values['dry-run']) === Boolean(expectedDigest) ||
      (expectedDigest !== undefined && !/^[0-9a-f]{64}$/.test(expectedDigest)) ||
      Object.keys(values).some(key => !['data-dir', 'dry-run', 'expect-digest'].includes(key))) throw new Error(usage);
    const path = await realpath(resolve(values['data-dir']));
    if (!(await stat(path)).isDirectory()) throw new Error('Choose an existing entity storage directory.');
    const registry = createBuiltinRegistry();
    const app = validate(JSON.parse(await readInput(input)), registry);
    const reader = createFileStorage(path, { ...entityMaintenanceLimits, readOnly: true });
    const storage = {
      read: reader.read,
      save: (...args) => createFileStorage(path, entityMaintenanceLimits).save(...args)
    };
    const report = maintainEntityRecord({ storage, app, registry, action: command.slice('entity-'.length),
      entityId: positionals[2], recordId: positionals[3], expectedDigest, scope: path });
    console.log(JSON.stringify(report, null, 2));
    if (report.blocked) process.exitCode = 1;
    return;
  }
  if (['backup', 'restore', 'migrate'].includes(command)) {
    if (!input || positionals.length !== 2 || values.port !== undefined || values['mock-catalog'] || values['pallattu-table'] || values['pallattu-charts'] || values['pallattu-deck']) {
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
    ...(values['pallattu-deck'] ? registerPallattuDeck(registry) : [])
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
    const settings = { directory: releaseDir, registry, storage };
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
    directory: releaseDir, registry, recordStore: fingerprint(canonicalData)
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
