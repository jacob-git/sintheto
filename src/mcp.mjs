import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, constants, fstatSync, linkSync, lstatSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, unlink } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { appPages, walkBlocks } from './application.mjs';
import { acceptAuthoringResponse, AuthoringMigrationError, createAuthoringRequest } from './authoring.mjs';
import { assertSafeInsideRoot, inspectWorkspaceEntries, loadBlueprintSource } from './blueprint-files.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { exportCatalog } from './catalog.mjs';
import { validate } from './definition.mjs';
import { fingerprint } from './fingerprint.mjs';
import { compareBlueprints, createPreviewWorkspace } from './preview.mjs';
import { loadStarter, loadStarterCatalog, loadStarterManifest } from './starter-templates.mjs';
import { assertBlueprintSize, id, maxBlueprintTotalBytes } from './validation.mjs';
import { planWorkflowRehearsal, runWorkflowRehearsal } from './workflow-rehearsal.mjs';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };

const supportedVersions = ['2025-06-18', '2025-03-26', '2024-11-05'];
const maxMessageBytes = 1024 * 1024;
const fingerprintPattern = /^[a-f0-9]{64}$/;
const schemaUrl = new URL('../docs/app-v1.schema.json', import.meta.url);

class JsonRpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
const jsonText = value => JSON.stringify(value, null, 2);

function toolResult(payload, isError = false, summary) {
  return {
    content: [{ type: 'text', text: summary ?? jsonText(payload) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {})
  };
}

function summarizeBlueprint(app, registry) {
  const pages = appPages(app).map(page => ({
    id: page.id,
    title: page.title,
    ...(page.recordSource ? { recordSource: page.recordSource } : {})
  }));
  const entities = (app.entities ?? []).map(entity => ({
    id: entity.id,
    label: entity.label,
    fields: entity.fields.map(field => ({
      id: field.id,
      type: field.type,
      ...(field.target ? { target: field.target } : {})
    }))
  }));
  const workflows = [];
  for (const page of appPages(app)) {
    for (const { block } of walkBlocks(page.blocks, registry)) {
      if (block.type === 'workflow') {
        workflows.push({
          id: block.id,
          heading: block.heading,
          pageId: page.id,
          initial: block.initial,
          states: block.states.map(state => ({ id: state.id, label: state.label, next: state.next ?? [] }))
        });
      }
    }
  }
  return {
    appId: app.id,
    title: app.title,
    fingerprint: fingerprint(app),
    pages,
    entities,
    workflows
  };
}

function checkEditCompatibility(base, candidate, registry) {
  try {
    const request = createAuthoringRequest({ goal: 'Edit compatibility check', existing: base, registry });
    acceptAuthoringResponse({
      response: { kind: 'draft', baseFingerprint: request.baseFingerprint, definition: candidate },
      existing: base,
      registry
    });
    return { compatible: true, migrationRequired: false };
  } catch (error) {
    if (error instanceof AuthoringMigrationError) {
      return {
        compatible: false,
        migrationRequired: true,
        issue: error.message,
        migration: { subject: error.subject, before: error.before, after: error.after }
      };
    }
    return { compatible: false, migrationRequired: false, issue: error.message };
  }
}

function accessPolicy(app, registry) {
  return fingerprint({
    app: app.access ?? null,
    workflows: Object.fromEntries(appPages(app).flatMap(page =>
      [...walkBlocks(page.blocks, registry)].filter(({ block }) => block.type === 'workflow' && block.access)
        .map(({ block }) => [block.id, block.access])))
  });
}

async function ensureDirectory(dirPath) {
  let stats;
  try {
    stats = await lstat(dirPath);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Workspace apps directory does not exist: ' + dirPath);
    throw error;
  }
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    throw new Error('Workspace apps path must be a real directory, not a symbolic link: ' + dirPath);
  }
}

function workspaceBlueprintBytes(path) {
  let file;
  try {
    if (lstatSync(path).isSymbolicLink()) throw new Error('Target blueprint cannot be a symbolic link.');
    file = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error.code === 'ELOOP') throw new Error('Target blueprint cannot be a symbolic link.');
    throw error;
  }
  try {
    const info = fstatSync(file);
    if (!info.isFile()) throw new Error('Target blueprint must be a regular file.');
    if (info.size > maxBlueprintTotalBytes) throw new Error('Target blueprint exceeds the 640 KiB limit.');
    const bytes = Buffer.alloc(maxBlueprintTotalBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(file, bytes, length, bytes.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length > maxBlueprintTotalBytes) throw new Error('Target blueprint exceeds the 640 KiB limit.');
    return bytes.subarray(0, length);
  } finally { closeSync(file); }
}

function cleanup(path) {
  try { unlinkSync(path); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

const toolDefinitions = [
  {
    name: 'sintheto_get_catalog',
    title: 'Get capability catalog',
    description: 'Return installed Sintheto capabilities, field contracts, connectors, themes, and the app-v1 schema.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'sintheto_list_starters',
    title: 'List starter blueprints',
    description: 'List all built-in Sintheto starter apps with audience, job, capabilities, and fixture presets.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'sintheto_get_starter',
    title: 'Get starter blueprint',
    description: 'Load a starter blueprint manifest, validated JSON definition, fingerprint, and optional fixture preset.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['starterId'],
      additionalProperties: false,
      properties: {
        starterId: { type: 'string', description: 'Starter ID from sintheto_list_starters.' },
        includeFixtures: { type: 'boolean', description: 'Include sample or blank fixtures when true.' },
        preset: { type: 'string', enum: ['sample', 'blank'], description: 'Fixture preset (sample or blank).' }
      }
    }
  },
  {
    name: 'sintheto_validate_blueprint',
    title: 'Validate blueprint',
    description: 'Validate a candidate v1 JSON app definition against the runtime catalog and optionally check edit compatibility against a base definition.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['definition'],
      additionalProperties: false,
      properties: {
        definition: { type: 'object', description: 'Candidate Sintheto v1 blueprint JSON object.' },
        base: { type: 'object', description: 'Optional baseline blueprint JSON object for edit compatibility and diff.' }
      }
    }
  },
  {
    name: 'sintheto_diff_blueprint',
    title: 'Diff blueprints',
    description: 'Validate before and after blueprints, compute structural changes, and report edit compatibility or migration requirements.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['before', 'after'],
      additionalProperties: false,
      properties: {
        before: { type: 'object', description: 'Baseline blueprint JSON object.' },
        after: { type: 'object', description: 'Updated blueprint JSON object.' }
      }
    }
  },
  {
    name: 'sintheto_rehearse_workflow',
    title: 'Rehearse workflow rules',
    description: 'Run isolated workflow intake threshold checks using auto-planned boundary cases or explicit numeric test cases.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['candidate'],
      additionalProperties: false,
      properties: {
        candidate: { type: 'object', description: 'Candidate blueprint JSON object.' },
        previous: { type: 'object', description: 'Optional previous blueprint to auto-plan changed numeric branch cases.' },
        cases: {
          type: 'array',
          description: 'Optional explicit test cases.',
          items: {
            type: 'object',
            required: ['workflow', 'field', 'amount', 'expected'],
            additionalProperties: false,
            properties: {
              workflow: { type: 'string' },
              field: { type: 'string' },
              amount: { type: 'number' },
              expected: { type: 'string' }
            }
          }
        }
      }
    }
  },
  {
    name: 'sintheto_preview_blueprint',
    title: 'Preview blueprint on loopback',
    description: 'Start or hot-update an isolated local loopback preview server for a validated blueprint, or stop an active preview.',
    annotations: { readOnlyHint: false, idempotentHint: true },
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        definition: { type: 'object', description: 'Validated v1 blueprint JSON object to preview.' },
        base: { type: 'object', description: 'Optional baseline blueprint for preview diff review.' },
        starterFixtures: { type: 'string', description: 'Optional starter ID to seed sample or blank fixtures.' },
        preset: { type: 'string', enum: ['sample', 'blank'] },
        port: { type: 'integer', minimum: 0, maximum: 65535, description: 'Optional loopback port (defaults to ephemeral).' },
        stop: { type: 'boolean', description: 'Stop the active preview server instead of starting or updating.' }
      }
    }
  },
  {
    name: 'sintheto_list_workspace_apps',
    title: 'List workspace apps',
    description: 'List validated single-file and folder-per-app blueprints currently present in the configured --apps-dir folder.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'sintheto_get_workspace_app',
    title: 'Get workspace app',
    description: 'Load summary, layout (file or folder), fingerprint, and optional full definition for an app in --apps-dir.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['appId'],
      additionalProperties: false,
      properties: {
        appId: { type: 'string', description: 'Workspace app ID.' },
        includeDefinition: { type: 'boolean', description: 'Include the assembled JSON definition when true.' }
      }
    }
  },
  {
    name: 'sintheto_get_blueprint_slice',
    title: 'Get blueprint slice',
    description: 'Read a single section (meta, page, entity, workflow, or translations) of a workspace app without loading the full JSON.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: 'object',
      required: ['appId', 'section'],
      additionalProperties: false,
      properties: {
        appId: { type: 'string', description: 'Workspace app ID.' },
        section: { type: 'string', enum: ['meta', 'page', 'entity', 'workflow', 'translations'] },
        pageId: { type: 'string', description: 'Required when section is page.' },
        entityId: { type: 'string', description: 'Required when section is entity.' },
        workflowId: { type: 'string', description: 'Required when section is workflow.' },
        locale: { type: 'string', description: 'Optional locale tag when section is translations.' }
      }
    }
  },
  {
    name: 'sintheto_update_blueprint_slice',
    title: 'Update blueprint slice',
    description: 'Update or remove one slice (meta, page, entity, or translations) of an existing workspace app by reviewed fingerprint, keeping folder layouts modular.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    inputSchema: {
      type: 'object',
      required: ['appId', 'expectedFingerprint', 'section'],
      additionalProperties: false,
      properties: {
        appId: { type: 'string', description: 'Workspace app ID.' },
        expectedFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'Reviewed fingerprint of the current workspace app.' },
        section: { type: 'string', enum: ['meta', 'page', 'entity', 'translations'] },
        operation: { type: 'string', enum: ['upsert', 'delete'], description: 'Defaults to upsert.' },
        pageId: { type: 'string', description: 'Page ID for page slice updates or deletion.' },
        entityId: { type: 'string', description: 'Entity ID for entity slice updates or deletion.' },
        locale: { type: 'string', description: 'Locale code for translations slice updates or deletion.' },
        value: { type: 'object', description: 'Slice JSON payload for upsert operations.' },
        allowMigration: { type: 'boolean', description: 'Allow breaking schema or state changes that require data migration.' }
      }
    }
  },
  {
    name: 'sintheto_save_blueprint',
    title: 'Save blueprint to workspace',
    description: 'Create a new blueprint or replace a reviewed single-file workspace revision by fingerprint. Existing files are never overwritten implicitly.',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    inputSchema: {
      type: 'object',
      required: ['definition'],
      additionalProperties: false,
      properties: {
        definition: { type: 'object', description: 'Validated v1 blueprint JSON object to save as <id>.json.' },
        expectedFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'Required for replacement. Use the reviewed workspace blueprint fingerprint; omit for create-only.' },
        allowMigration: { type: 'boolean', description: 'Allow breaking schema or state edits that require data migration when overwriting an existing app.' }
      }
    }
  }
];

const resourceDefinitions = [
  {
    uri: 'sintheto://catalog',
    name: 'catalog',
    title: 'Sintheto Capability Catalog',
    description: 'Live capability, connector, and theme catalog exported from the active runtime registry.',
    mimeType: 'application/json'
  },
  {
    uri: 'sintheto://starters',
    name: 'starters',
    title: 'Sintheto Starter Catalog',
    description: 'Built-in Sintheto starter manifests and declarative delivery contracts.',
    mimeType: 'application/json'
  },
  {
    uri: 'sintheto://schema/app-v1',
    name: 'app-v1-schema',
    title: 'Sintheto App v1 JSON Schema',
    description: 'Canonical JSON Schema for Sintheto version 1 application blueprints.',
    mimeType: 'application/json'
  }
];

const promptDefinitions = [
  {
    name: 'create-sintheto-app',
    title: 'Create Sintheto app blueprint',
    description: 'Guide an AI assistant to inspect the Sintheto catalog, pick a starter if appropriate, validate JSON, and preview a new app.',
    arguments: [
      { name: 'goal', description: 'What the app should do, who uses it, and key workflow rules.', required: true },
      { name: 'starter', description: 'Optional starter ID to start from.', required: false }
    ]
  },
  {
    name: 'remix-sintheto-app',
    title: 'Remix an existing Sintheto app',
    description: 'Safely inspect, modify, diff, rehearse, and preview an existing starter or workspace blueprint.',
    arguments: [
      { name: 'change', description: 'Requested behavior, rule, field, or layout change.', required: true },
      { name: 'starter', description: 'Optional starter ID to remix.', required: false },
      { name: 'appId', description: 'Optional workspace app ID from --apps-dir.', required: false }
    ]
  }
];

export function createMcpServer({
  registry = createBuiltinRegistry(),
  appsDir,
  rehearseIntegrations = false,
  version = pkg.version
} = {}) {
  const resolvedAppsDir = appsDir === undefined ? null : resolve(appsDir);
  let activePreview = null;

  async function stopPreview() {
    if (!activePreview) return false;
    const current = activePreview;
    activePreview = null;
    if (current.server.listening) {
      await new Promise(done => {
        current.server.close(done);
        current.server.closeAllConnections();
      });
    }
    return true;
  }

  function validateOrReport(input, label = 'definition') {
    if (!isPlainObject(input)) {
      return { ok: false, error: { message: label + ' must be a JSON object.' } };
    }
    try {
      assertBlueprintSize(input);
      return { ok: true, app: validate(structuredClone(input), registry) };
    } catch (error) {
      return { ok: false, error: { message: error.message, path: error.path, code: error.code, capability: error.capability } };
    }
  }

  async function scanWorkspaceApps(dirPath) {
    const entries = await inspectWorkspaceEntries(dirPath);
    const groups = new Map();
    const errors = [];
    for (const entry of entries) {
      try {
        const loaded = await loadBlueprintSource(entry.path, { rootDir: dirPath });
        const app = validate(loaded.definition, registry);
        if (!groups.has(app.id)) groups.set(app.id, []);
        groups.get(app.id).push({ entry, app, layout: entry.kind, fingerprint: fingerprint(app) });
      } catch (error) {
        errors.push(entry.name + ': ' + error.message);
      }
    }
    const apps = new Map();
    for (const [appId, items] of groups) {
      if (items.length === 1) apps.set(appId, items[0]);
      else errors.push('Duplicate app id: ' + appId);
    }
    return { apps, errors };
  }

  async function writeAtomicWorkspaceFile(filePath, content, canonicalRoot) {
    const info = await lstat(filePath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info && (info.isSymbolicLink() || !info.isFile())) {
      throw new Error('Target blueprint file must be a regular file, not a symbolic link.');
    }
    if (info) await assertSafeInsideRoot(filePath, canonicalRoot);
    const dir = join(filePath, '..');
    const tempPath = join(dir, '.mcp-' + randomUUID() + '.tmp');
    writeFileSync(tempPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    try {
      renameSync(tempPath, filePath);
    } finally {
      cleanup(tempPath);
    }
  }

  async function findSubdirItemPath(subdirPath, canonicalRoot, targetId) {
    const info = await lstat(subdirPath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!info) return null;
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error('Blueprint section directory cannot be a symbolic link.');
    }
    await assertSafeInsideRoot(subdirPath, canonicalRoot);
    const entries = await readdir(subdirPath, { withFileTypes: true });
    for (const item of entries.filter(e => !e.name.startsWith('.') && /\.json$/i.test(e.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = join(subdirPath, item.name);
      if (item.isSymbolicLink() || !item.isFile()) {
        throw new Error('Blueprint section entry must be a regular file: ' + item.name);
      }
      const parsed = JSON.parse(await readFile(fullPath, 'utf8'));
      if (parsed?.id === targetId) return { path: fullPath, name: item.name, parsed };
    }
    return null;
  }

  async function callTool(name, rawArgs) {
    const args = rawArgs === undefined ? {} : rawArgs;
    if (!isPlainObject(args)) throw new JsonRpcError(-32602, 'Tool arguments must be an object.');

    switch (name) {
      case 'sintheto_get_catalog': {
        return toolResult(exportCatalog(registry));
      }

      case 'sintheto_list_starters': {
        const starters = await loadStarterCatalog(registry);
        return toolResult({ starters });
      }

      case 'sintheto_get_starter': {
        if (typeof args.starterId !== 'string' || !args.starterId.trim()) {
          throw new JsonRpcError(-32602, 'starterId is required.');
        }
        const preset = args.preset ?? 'sample';
        if (!['sample', 'blank'].includes(preset)) {
          throw new JsonRpcError(-32602, 'preset must be sample or blank.');
        }
        const manifest = await loadStarterManifest(args.starterId, registry);
        const loaded = manifest && await loadStarter(args.starterId, Date.now(), { preset });
        if (!manifest || !loaded) {
          return toolResult({
            error: 'Unknown starter ID: ' + args.starterId,
            availableStarters: (await loadStarterCatalog(registry)).map(item => item.id)
          }, true);
        }
        const validated = validate(loaded.definition, registry);
        return toolResult({
          manifest,
          definition: validated,
          fingerprint: fingerprint(validated),
          ...(args.includeFixtures ? { preset, fixtures: loaded.fixtures } : {})
        });
      }

      case 'sintheto_validate_blueprint': {
        if (!isPlainObject(args.definition)) {
          return toolResult({ valid: false, error: { message: 'definition must be a JSON object.' } }, true);
        }
        const candidate = validateOrReport(args.definition, 'definition');
        if (!candidate.ok) {
          return toolResult({ valid: false, error: candidate.error });
        }
        const summary = summarizeBlueprint(candidate.app, registry);
        if (args.base === undefined) {
          return toolResult({ valid: true, ...summary });
        }
        const baseline = validateOrReport(args.base, 'base');
        if (!baseline.ok) {
          return toolResult({ valid: false, error: { message: 'Invalid base blueprint: ' + baseline.error.message, ...baseline.error } }, true);
        }
        const compatibility = checkEditCompatibility(baseline.app, candidate.app, registry);
        const diff = compareBlueprints(baseline.app, candidate.app);
        return toolResult({ valid: true, ...summary, ...compatibility, diff });
      }

      case 'sintheto_diff_blueprint': {
        const before = validateOrReport(args.before, 'before');
        if (!before.ok) return toolResult({ error: before.error }, true);
        const after = validateOrReport(args.after, 'after');
        if (!after.ok) return toolResult({ error: after.error }, true);
        const compatibility = checkEditCompatibility(before.app, after.app, registry);
        const diff = compareBlueprints(before.app, after.app);
        return toolResult({
          beforeAppId: before.app.id,
          afterAppId: after.app.id,
          ...compatibility,
          diff
        });
      }

      case 'sintheto_rehearse_workflow': {
        const candidate = validateOrReport(args.candidate, 'candidate');
        if (!candidate.ok) return toolResult({ error: candidate.error }, true);
        let previousApp;
        if (args.previous !== undefined) {
          const previous = validateOrReport(args.previous, 'previous');
          if (!previous.ok) return toolResult({ error: previous.error }, true);
          previousApp = previous.app;
        }
        const workflows = new Map();
        for (const page of appPages(candidate.app)) {
          for (const { block } of walkBlocks(page.blocks, registry)) {
            if (block.type === 'workflow') workflows.set(block.id, block);
          }
        }
        let cases;
        let note = '';
        if (args.cases !== undefined) {
          if (!Array.isArray(args.cases) || !args.cases.length || args.cases.length > 12) {
            return toolResult({ error: 'cases must be an array of 1 to 12 items.' }, true);
          }
          cases = [];
          for (const entry of args.cases) {
            if (!isPlainObject(entry) || typeof entry.workflow !== 'string' || typeof entry.field !== 'string' ||
                typeof entry.amount !== 'number' || !Number.isFinite(entry.amount) || typeof entry.expected !== 'string') {
              return toolResult({ error: 'Each case needs workflow, field, finite number amount, and expected state ID.' }, true);
            }
            const workflow = workflows.get(entry.workflow);
            if (!workflow) return toolResult({ error: 'Unknown workflow in case: ' + entry.workflow }, true);
            if (!workflow.numberFields?.some(field => field.id === entry.field)) {
              return toolResult({ error: 'Unknown numeric field "' + entry.field + '" on workflow "' + entry.workflow + '".' }, true);
            }
            if (!workflow.states.some(state => state.id === entry.expected)) {
              return toolResult({ error: 'Unknown expected state "' + entry.expected + '" on workflow "' + entry.workflow + '".' }, true);
            }
            cases.push({
              workflow: entry.workflow,
              field: entry.field,
              amount: entry.amount,
              expected: entry.expected
            });
          }
        } else if (previousApp) {
          const planned = planWorkflowRehearsal(previousApp, candidate.app, registry);
          cases = planned.cases;
          note = planned.note;
        } else {
          return toolResult({ error: 'Provide either previous (to auto-plan numeric boundary cases) or explicit cases.' }, true);
        }
        const results = cases.length ? runWorkflowRehearsal(candidate.app, registry, cases) : [];
        return toolResult({
          note,
          cases,
          results,
          allMatched: results.length > 0 && results.every(item => item.matched)
        });
      }

      case 'sintheto_preview_blueprint': {
        if (args.stop === true) {
          const stopped = await stopPreview();
          return toolResult({ stopped });
        }
        if (args.port !== undefined && (!Number.isSafeInteger(args.port) || args.port < 0 || args.port > 65535)) {
          throw new JsonRpcError(-32602, 'port must be an integer from 0 to 65535.');
        }
        const candidate = validateOrReport(args.definition, 'definition');
        if (!candidate.ok) return toolResult({ error: candidate.error }, true);
        let baseApp;
        if (args.base !== undefined) {
          const baseline = validateOrReport(args.base, 'base');
          if (!baseline.ok) return toolResult({ error: baseline.error }, true);
          baseApp = baseline.app;
        }
        let fixtures = [];
        if (args.starterFixtures !== undefined) {
          const preset = args.preset ?? 'sample';
          if (!['sample', 'blank'].includes(preset)) {
            throw new JsonRpcError(-32602, 'preset must be sample or blank.');
          }
          const loaded = await loadStarter(args.starterFixtures, Date.now(), { preset });
          if (!loaded) {
            return toolResult({
              error: 'Unknown starterFixtures ID: ' + args.starterFixtures,
              availableStarters: (await loadStarterCatalog(registry)).map(item => item.id)
            }, true);
          }
          fixtures = loaded.fixtures;
        }
        let updated = false;
        if (activePreview && (args.port === undefined || args.port === activePreview.requestedPort)) {
          try {
            activePreview.workspace.replace(candidate.app, baseApp, fixtures);
          } catch (error) {
            return toolResult({ error: error.message }, true);
          }
          updated = true;
        } else {
          await stopPreview();
          const workspace = createPreviewWorkspace({ rehearseIntegrations, appThemes: flagshipThemes });
          try {
            workspace.replace(candidate.app, baseApp, fixtures);
          } catch (error) {
            return toolResult({ error: error.message }, true);
          }
          const server = workspace.runtime();
          const listenPort = args.port ?? 0;
          server.listen(listenPort, '127.0.0.1');
          await once(server, 'listening');
          activePreview = { workspace, server, requestedPort: args.port };
        }
        const port = activePreview.server.address().port;
        const origin = 'http://127.0.0.1:' + port;
        return toolResult({
          url: origin + '/__sintheto/preview',
          appUrl: origin + '/' + candidate.app.id,
          port,
          appId: candidate.app.id,
          title: candidate.app.title,
          updated
        });
      }

      case 'sintheto_list_workspace_apps': {
        if (!resolvedAppsDir) {
          return toolResult({
            configured: false,
            message: 'No workspace apps directory configured. Start sintheto mcp with --apps-dir <directory> to list or save workspace apps.'
          });
        }
        await ensureDirectory(resolvedAppsDir);
        const { apps, errors } = await scanWorkspaceApps(resolvedAppsDir);
        return toolResult({
          configured: true,
          appsDir: resolvedAppsDir,
          apps: [...apps.values()].map(({ app, layout, fingerprint: appFingerprint }) => ({
            id: app.id,
            title: app.title,
            version: app.version,
            layout,
            pages: appPages(app).length,
            entities: (app.entities ?? []).length,
            locales: Object.keys(app.translations ?? {}),
            fingerprint: appFingerprint
          })),
          errors
        });
      }

      case 'sintheto_get_workspace_app': {
        if (!resolvedAppsDir) {
          return toolResult({
            error: 'No workspace apps directory configured. Start sintheto mcp with --apps-dir <directory>.'
          }, true);
        }
        if (typeof args.appId !== 'string' || !args.appId.trim()) {
          throw new JsonRpcError(-32602, 'appId is required.');
        }
        await ensureDirectory(resolvedAppsDir);
        const { apps } = await scanWorkspaceApps(resolvedAppsDir);
        const found = apps.get(args.appId.trim());
        if (!found) {
          return toolResult({
            error: 'Workspace app not found: ' + args.appId,
            availableApps: [...apps.keys()]
          }, true);
        }
        return toolResult({
          appId: found.app.id,
          title: found.app.title,
          version: found.app.version,
          layout: found.layout,
          path: found.entry.path,
          fingerprint: found.fingerprint,
          locales: Object.keys(found.app.translations ?? {}),
          summary: summarizeBlueprint(found.app, registry),
          ...(args.includeDefinition ? { definition: found.app } : {})
        });
      }

      case 'sintheto_get_blueprint_slice': {
        if (!resolvedAppsDir) {
          return toolResult({
            error: 'No workspace apps directory configured. Start sintheto mcp with --apps-dir <directory>.'
          }, true);
        }
        if (typeof args.appId !== 'string' || !args.appId.trim()) {
          throw new JsonRpcError(-32602, 'appId is required.');
        }
        if (!['meta', 'page', 'entity', 'workflow', 'translations'].includes(args.section)) {
          throw new JsonRpcError(-32602, 'section must be meta, page, entity, workflow, or translations.');
        }
        await ensureDirectory(resolvedAppsDir);
        const { apps } = await scanWorkspaceApps(resolvedAppsDir);
        const found = apps.get(args.appId.trim());
        if (!found) {
          return toolResult({ error: 'Workspace app not found: ' + args.appId, availableApps: [...apps.keys()] }, true);
        }
        const { app, layout, fingerprint: appFingerprint } = found;
        let slice;
        if (args.section === 'meta') {
          slice = {
            version: app.version,
            id: app.id,
            title: app.title,
            ...(app.presentation ? { presentation: app.presentation } : {}),
            ...(app.timeZone ? { timeZone: app.timeZone } : {}),
            ...(app.access ? { access: app.access } : {}),
            pageIds: appPages(app).map(page => page.id),
            entityIds: (app.entities ?? []).map(entity => entity.id),
            locales: Object.keys(app.translations ?? {})
          };
        } else if (args.section === 'page') {
          if (typeof args.pageId !== 'string' || !args.pageId.trim()) {
            throw new JsonRpcError(-32602, 'pageId is required when section is page.');
          }
          const page = appPages(app).find(item => item.id === args.pageId.trim());
          if (!page) {
            return toolResult({ error: 'Page not found: ' + args.pageId, availablePageIds: appPages(app).map(item => item.id) }, true);
          }
          slice = page;
        } else if (args.section === 'entity') {
          if (typeof args.entityId !== 'string' || !args.entityId.trim()) {
            throw new JsonRpcError(-32602, 'entityId is required when section is entity.');
          }
          const entity = (app.entities ?? []).find(item => item.id === args.entityId.trim());
          if (!entity) {
            return toolResult({ error: 'Entity not found: ' + args.entityId, availableEntityIds: (app.entities ?? []).map(item => item.id) }, true);
          }
          slice = entity;
        } else if (args.section === 'workflow') {
          if (typeof args.workflowId !== 'string' || !args.workflowId.trim()) {
            throw new JsonRpcError(-32602, 'workflowId is required when section is workflow.');
          }
          const workflows = [];
          for (const page of appPages(app)) {
            for (const { block } of walkBlocks(page.blocks, registry)) {
              if (block.type === 'workflow') workflows.push({ pageId: page.id, workflow: block });
            }
          }
          const match = workflows.find(item => item.workflow.id === args.workflowId.trim());
          if (!match) {
            return toolResult({ error: 'Workflow not found: ' + args.workflowId, availableWorkflowIds: workflows.map(item => item.workflow.id) }, true);
          }
          slice = match;
        } else {
          if (typeof args.locale === 'string' && args.locale.trim()) {
            const locale = args.locale.trim();
            slice = {
              locale,
              entries: app.translations?.[locale] ?? null,
              availableLocales: Object.keys(app.translations ?? {})
            };
          } else {
            slice = {
              locales: Object.fromEntries(Object.entries(app.translations ?? {}).map(([k, v]) => [k, Object.keys(v).length]))
            };
          }
        }
        return toolResult({
          appId: app.id,
          layout,
          fingerprint: appFingerprint,
          section: args.section,
          slice
        });
      }

      case 'sintheto_update_blueprint_slice': {
        if (!resolvedAppsDir) {
          return toolResult({
            error: 'No workspace apps directory configured. Start sintheto mcp with --apps-dir <directory>.'
          }, true);
        }
        if (typeof args.appId !== 'string' || !args.appId.trim()) {
          throw new JsonRpcError(-32602, 'appId is required.');
        }
        const appId = args.appId.trim();
        id(appId, 'appId');
        const expected = args.expectedFingerprint;
        if (typeof expected !== 'string' || !fingerprintPattern.test(expected)) {
          return toolResult({ error: 'Use a full reviewed workspace fingerprint.' }, true);
        }
        if (!['meta', 'page', 'entity', 'translations'].includes(args.section)) {
          throw new JsonRpcError(-32602, 'section must be meta, page, entity, or translations.');
        }
        const operation = args.operation ?? 'upsert';
        if (!['upsert', 'delete'].includes(operation)) {
          throw new JsonRpcError(-32602, 'operation must be upsert or delete.');
        }
        if (args.allowMigration !== undefined && typeof args.allowMigration !== 'boolean') {
          return toolResult({ error: 'allowMigration must be a boolean.' }, true);
        }
        await ensureDirectory(resolvedAppsDir);
        const canonicalRoot = await realpath(resolvedAppsDir);
        const lockPath = join(resolvedAppsDir, '.' + appId + '.mcp-save.lock');
        let lock;
        try { lock = openSync(lockPath, 'wx', 0o600); }
        catch (error) {
          if (error.code === 'EEXIST') {
            return toolResult({
              code: 'workspace-save-busy',
              error: 'Another editor save owns this blueprint. Wait for it to finish, then review the current fingerprint.'
            }, true);
          }
          throw error;
        }
        try {
          const { apps } = await scanWorkspaceApps(resolvedAppsDir);
          const found = apps.get(appId);
          if (!found) {
            return toolResult({ error: 'Workspace app not found: ' + appId, availableApps: [...apps.keys()] }, true);
          }
          const { entry, app: existing, layout, fingerprint: currentFingerprint } = found;
          if (currentFingerprint !== expected) {
            return toolResult({
              code: 'workspace-revision-conflict',
              error: 'The target is not the reviewed workspace revision. Read the current blueprint, review its changes, and retry with the matching fingerprint.'
            }, true);
          }

          const candidate = structuredClone(existing);
          let sliceTargetId = null;
          if (args.section === 'meta') {
            if (operation !== 'upsert' || !isPlainObject(args.value)) {
              return toolResult({ error: 'meta slice requires operation upsert and a JSON object value.' }, true);
            }
            for (const key of Object.keys(args.value)) {
              if (!['title', 'presentation', 'timeZone'].includes(key)) {
                return toolResult({ error: 'meta slice only updates title, presentation, or timeZone (found: ' + key + ').' }, true);
              }
            }
            Object.assign(candidate, args.value);
          } else if (args.section === 'page') {
            const pagesList = candidate.pages ? candidate.pages : [{ id: 'home', title: candidate.title, blocks: candidate.blocks }];
            if (operation === 'upsert') {
              if (!isPlainObject(args.value)) return toolResult({ error: 'page upsert requires a page JSON object value.' }, true);
              const targetPageId = args.pageId?.trim() || args.value.id;
              if (typeof targetPageId !== 'string' || !targetPageId) {
                return toolResult({ error: 'page upsert requires value.id.' }, true);
              }
              if (args.value.id !== targetPageId) {
                return toolResult({ error: 'pageId does not match value.id.' }, true);
              }
              sliceTargetId = targetPageId;
              const idx = pagesList.findIndex(item => item.id === targetPageId);
              if (idx >= 0) pagesList[idx] = structuredClone(args.value);
              else pagesList.push(structuredClone(args.value));
              if (!candidate.pages) {
                if (pagesList.length === 1 && targetPageId === 'home' && !args.value.recordSource && !args.value.selections) {
                  candidate.title = args.value.title;
                  candidate.blocks = structuredClone(args.value.blocks);
                } else {
                  delete candidate.blocks;
                  candidate.pages = pagesList;
                }
              }
            } else {
              const targetPageId = args.pageId?.trim();
              if (!targetPageId) return toolResult({ error: 'page delete requires pageId.' }, true);
              if (!candidate.pages) return toolResult({ error: 'Cannot delete the only page of a single-page app.' }, true);
              const idx = candidate.pages.findIndex(item => item.id === targetPageId);
              if (idx < 0) return toolResult({ error: 'Page not found: ' + targetPageId }, true);
              candidate.pages.splice(idx, 1);
              sliceTargetId = targetPageId;
            }
          } else if (args.section === 'entity') {
            candidate.entities ??= [];
            if (operation === 'upsert') {
              if (!isPlainObject(args.value)) return toolResult({ error: 'entity upsert requires an entity JSON object value.' }, true);
              const targetEntityId = args.entityId?.trim() || args.value.id;
              if (typeof targetEntityId !== 'string' || !targetEntityId) {
                return toolResult({ error: 'entity upsert requires value.id.' }, true);
              }
              if (args.value.id !== targetEntityId) {
                return toolResult({ error: 'entityId does not match value.id.' }, true);
              }
              sliceTargetId = targetEntityId;
              const idx = candidate.entities.findIndex(item => item.id === targetEntityId);
              if (idx >= 0) candidate.entities[idx] = structuredClone(args.value);
              else candidate.entities.push(structuredClone(args.value));
            } else {
              const targetEntityId = args.entityId?.trim();
              if (!targetEntityId) return toolResult({ error: 'entity delete requires entityId.' }, true);
              const idx = candidate.entities.findIndex(item => item.id === targetEntityId);
              if (idx < 0) return toolResult({ error: 'Entity not found: ' + targetEntityId }, true);
              candidate.entities.splice(idx, 1);
              if (!candidate.entities.length) delete candidate.entities;
              sliceTargetId = targetEntityId;
            }
          } else {
            const locale = args.locale?.trim();
            if (!locale) return toolResult({ error: 'translations slice requires locale.' }, true);
            sliceTargetId = locale;
            candidate.translations ??= {};
            if (operation === 'upsert') {
              if (!isPlainObject(args.value)) return toolResult({ error: 'translations upsert requires a dictionary object value.' }, true);
              candidate.translations[locale] = structuredClone(args.value);
            } else {
              if (!Object.hasOwn(candidate.translations, locale)) {
                return toolResult({ error: 'Locale not found: ' + locale }, true);
              }
              delete candidate.translations[locale];
              if (!Object.keys(candidate.translations).length) delete candidate.translations;
            }
          }

          const checked = validateOrReport(candidate, 'definition');
          if (!checked.ok) return toolResult({ error: checked.error }, true);
          if (accessPolicy(existing, registry) !== accessPolicy(checked.app, registry)) {
            return toolResult({ error: 'Workspace saves cannot change the app or protected workflow access policy.' }, true);
          }
          const compatibility = checkEditCompatibility(existing, checked.app, registry);
          if (!compatibility.compatible && !(compatibility.migrationRequired && args.allowMigration === true)) {
            return toolResult({
              error: compatibility.issue,
              migrationRequired: compatibility.migrationRequired,
              ...(compatibility.migration ? { migration: compatibility.migration } : {})
            }, true);
          }

          const updatedFiles = [];
          if (layout === 'file') {
            const content = JSON.stringify(checked.app, null, 2) + '\n';
            await writeAtomicWorkspaceFile(entry.path, content, canonicalRoot);
            updatedFiles.push(relative(canonicalRoot, entry.path));
          } else {
            const folderPath = entry.path;
            const appJsonPath = join(folderPath, 'app.json');
            const rawApp = JSON.parse(await readFile(appJsonPath, 'utf8'));
            if (args.section === 'meta') {
              Object.assign(rawApp, args.value);
              await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
              updatedFiles.push(relative(canonicalRoot, appJsonPath));
            } else if (args.section === 'page') {
              const pagesDir = join(folderPath, 'pages');
              const match = await findSubdirItemPath(pagesDir, canonicalRoot, sliceTargetId);
              if (operation === 'upsert') {
                if (match) {
                  await writeAtomicWorkspaceFile(match.path, JSON.stringify(args.value, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, match.path));
                } else if (Array.isArray(rawApp.pages)) {
                  const idx = rawApp.pages.findIndex(item => item.id === sliceTargetId);
                  if (idx >= 0) rawApp.pages[idx] = args.value;
                  else rawApp.pages.push(args.value);
                  await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, appJsonPath));
                } else {
                  await mkdir(pagesDir, { recursive: true, mode: 0o755 });
                  if (rawApp.blocks) {
                    const homePage = { id: 'home', title: rawApp.title, blocks: rawApp.blocks };
                    delete rawApp.blocks;
                    const homePath = join(pagesDir, '01-home.json');
                    await writeAtomicWorkspaceFile(homePath, JSON.stringify(homePage, null, 2) + '\n', canonicalRoot);
                    updatedFiles.push(relative(canonicalRoot, homePath));
                    await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                    updatedFiles.push(relative(canonicalRoot, appJsonPath));
                  }
                  const existingCount = (await readdir(pagesDir).catch(() => [])).filter(name => /\.json$/i.test(name)).length;
                  const nextFile = join(pagesDir, String(existingCount + 1).padStart(2, '0') + '-' + sliceTargetId + '.json');
                  await writeAtomicWorkspaceFile(nextFile, JSON.stringify(args.value, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, nextFile));
                }
              } else if (match) {
                await assertSafeInsideRoot(match.path, canonicalRoot);
                await unlink(match.path);
                updatedFiles.push(relative(canonicalRoot, match.path));
              } else if (Array.isArray(rawApp.pages)) {
                rawApp.pages = rawApp.pages.filter(item => item.id !== sliceTargetId);
                await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                updatedFiles.push(relative(canonicalRoot, appJsonPath));
              }
            } else if (args.section === 'entity') {
              const entitiesDir = join(folderPath, 'entities');
              const match = await findSubdirItemPath(entitiesDir, canonicalRoot, sliceTargetId);
              if (operation === 'upsert') {
                if (match) {
                  await writeAtomicWorkspaceFile(match.path, JSON.stringify(args.value, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, match.path));
                } else if (Array.isArray(rawApp.entities) && rawApp.entities.some(item => item.id === sliceTargetId)) {
                  rawApp.entities = rawApp.entities.map(item => item.id === sliceTargetId ? args.value : item);
                  await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, appJsonPath));
                } else {
                  await mkdir(entitiesDir, { recursive: true, mode: 0o755 });
                  const existingFiles = (await readdir(entitiesDir).catch(() => [])).filter(name => /\.json$/i.test(name));
                  const usesNumericPrefix = existingFiles.some(name => /^\d+-/.test(name));
                  const fileName = usesNumericPrefix
                    ? String(existingFiles.length + 1).padStart(2, '0') + '-' + sliceTargetId + '.json'
                    : sliceTargetId + '.json';
                  const targetFile = join(entitiesDir, fileName);
                  await writeAtomicWorkspaceFile(targetFile, JSON.stringify(args.value, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, targetFile));
                }
              } else if (match) {
                await assertSafeInsideRoot(match.path, canonicalRoot);
                await unlink(match.path);
                updatedFiles.push(relative(canonicalRoot, match.path));
              } else if (Array.isArray(rawApp.entities)) {
                rawApp.entities = rawApp.entities.filter(item => item.id !== sliceTargetId);
                if (!rawApp.entities.length) delete rawApp.entities;
                await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                updatedFiles.push(relative(canonicalRoot, appJsonPath));
              }
            } else {
              const translationsDir = join(folderPath, 'translations');
              const localeFile = join(translationsDir, sliceTargetId + '.json');
              const hasInlineLocale = isPlainObject(rawApp.translations) && Object.hasOwn(rawApp.translations, sliceTargetId);
              if (operation === 'upsert') {
                if (hasInlineLocale) {
                  rawApp.translations[sliceTargetId] = args.value;
                  await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, appJsonPath));
                } else {
                  await mkdir(translationsDir, { recursive: true, mode: 0o755 });
                  await writeAtomicWorkspaceFile(localeFile, JSON.stringify(args.value, null, 2) + '\n', canonicalRoot);
                  updatedFiles.push(relative(canonicalRoot, localeFile));
                }
              } else if (hasInlineLocale) {
                delete rawApp.translations[sliceTargetId];
                if (!Object.keys(rawApp.translations).length) delete rawApp.translations;
                await writeAtomicWorkspaceFile(appJsonPath, JSON.stringify(rawApp, null, 2) + '\n', canonicalRoot);
                updatedFiles.push(relative(canonicalRoot, appJsonPath));
              } else {
                await assertSafeInsideRoot(localeFile, canonicalRoot);
                await unlink(localeFile);
                updatedFiles.push(relative(canonicalRoot, localeFile));
              }
            }
          }

          return toolResult({
            saved: true,
            appId: checked.app.id,
            layout,
            section: args.section,
            operation,
            updatedFiles,
            previousFingerprint: expected,
            fingerprint: fingerprint(checked.app)
          });
        } catch (error) {
          return toolResult({ error: error.message }, true);
        } finally {
          try { closeSync(lock); } finally { cleanup(lockPath); }
        }
      }

      case 'sintheto_save_blueprint': {
        if (!resolvedAppsDir) {
          return toolResult({
            error: 'No workspace apps directory configured. Start sintheto mcp with --apps-dir <directory> to save blueprints.'
          }, true);
        }
        await ensureDirectory(resolvedAppsDir);
        const candidate = validateOrReport(args.definition, 'definition');
        if (!candidate.ok) return toolResult({ error: candidate.error }, true);
        id(candidate.app.id, 'app.id');
        const folderConflict = await lstat(join(resolvedAppsDir, candidate.app.id, 'app.json')).then(() => true, error => {
          if (error.code === 'ENOENT') return false;
          throw error;
        });
        if (folderConflict) {
          return toolResult({
            code: 'workspace-folder-layout',
            error: 'This app uses a modular folder layout (' + candidate.app.id + '/). Use sintheto_update_blueprint_slice to edit slices safely.'
          }, true);
        }
        const content = JSON.stringify(candidate.app, null, 2) + '\n';
        const bytes = Buffer.byteLength(content, 'utf8');
        const filename = candidate.app.id + '.json';
        const targetPath = join(resolvedAppsDir, filename);
        const expected = args.expectedFingerprint;
        if (expected !== undefined && (typeof expected !== 'string' || !fingerprintPattern.test(expected))) {
          return toolResult({ error: 'Use a full reviewed workspace fingerprint.' }, true);
        }
        if (args.allowMigration !== undefined && typeof args.allowMigration !== 'boolean') {
          return toolResult({ error: 'allowMigration must be a boolean.' }, true);
        }
        const conflict = () => toolResult({ code: 'workspace-revision-conflict',
          error: 'The target is not the reviewed workspace revision. Read the current blueprint, review its changes, and retry with the matching fingerprint. To create a copy, choose a new app ID.'
        }, true);
        const lockPath = join(resolvedAppsDir, '.' + candidate.app.id + '.mcp-save.lock');
        let lock;
        try { lock = openSync(lockPath, 'wx', 0o600); }
        catch (error) {
          if (error.code === 'EEXIST') return toolResult({ code: 'workspace-save-busy',
            error: 'Another editor save owns this blueprint. Wait for it to finish, then review the current fingerprint.' }, true);
          throw error;
        }
        const tempPath = join(resolvedAppsDir, '.' + candidate.app.id + '.' + randomUUID() + '.tmp');
        try {
          const target = workspaceBlueprintBytes(targetPath);
          if ((target && expected === undefined) || (!target && expected !== undefined)) return conflict();
          if (target) {
            const existing = validate(JSON.parse(target), registry);
            if (existing.id !== candidate.app.id || fingerprint(existing) !== expected) return conflict();
            if (accessPolicy(existing, registry) !== accessPolicy(candidate.app, registry)) {
              return toolResult({ error: 'Workspace saves cannot change the app or protected workflow access policy.' }, true);
            }
            const compatibility = checkEditCompatibility(existing, candidate.app, registry);
            if (!compatibility.compatible && !(compatibility.migrationRequired && args.allowMigration === true)) {
              return toolResult({
                error: compatibility.issue,
                migrationRequired: compatibility.migrationRequired,
                ...(compatibility.migration ? { migration: compatibility.migration } : {})
              }, true);
            }
          }
          writeFileSync(tempPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
          if (target) {
            const current = workspaceBlueprintBytes(targetPath);
            if (!current?.equals(target)) return conflict();
            renameSync(tempPath, targetPath);
          } else {
            // Do not replace a file created between the initial check and publication.
            try { linkSync(tempPath, targetPath); }
            catch (error) { if (error.code === 'EEXIST') return conflict(); throw error; }
          }
          return toolResult({
            saved: true,
            filename,
            path: targetPath,
            appId: candidate.app.id,
            title: candidate.app.title,
            fingerprint: fingerprint(candidate.app),
            bytes,
            replaced: target !== null
          });
        } catch (error) {
          return toolResult({ error: error.message }, true);
        } finally {
          try { cleanup(tempPath); }
          finally { try { closeSync(lock); } finally { cleanup(lockPath); } }
        }
      }

      default:
        throw new JsonRpcError(-32602, 'Unknown tool: ' + name);
    }
  }

  async function readResource(uri) {
    if (typeof uri !== 'string') throw new JsonRpcError(-32602, 'Resource uri must be a string.');
    if (uri === 'sintheto://catalog') {
      return { contents: [{ uri, mimeType: 'application/json', text: jsonText(exportCatalog(registry)) }] };
    }
    if (uri === 'sintheto://starters') {
      return { contents: [{ uri, mimeType: 'application/json', text: jsonText(await loadStarterCatalog(registry)) }] };
    }
    if (uri === 'sintheto://schema/app-v1') {
      const schemaText = await readFile(schemaUrl, 'utf8');
      return { contents: [{ uri, mimeType: 'application/json', text: schemaText }] };
    }
    throw new JsonRpcError(-32002, 'Resource not found: ' + uri, { uri });
  }

  function getPrompt(name, rawArgs) {
    const args = rawArgs === undefined ? {} : rawArgs;
    if (!isPlainObject(args)) throw new JsonRpcError(-32602, 'Prompt arguments must be an object.');
    if (name === 'create-sintheto-app') {
      if (typeof args.goal !== 'string' || !args.goal.trim()) {
        throw new JsonRpcError(-32602, 'Prompt create-sintheto-app requires goal.');
      }
      const starterNote = typeof args.starter === 'string' && args.starter.trim()
        ? ' Start from starter ID "' + args.starter.trim() + '" via sintheto_get_starter.'
        : ' Inspect available starters via sintheto_list_starters if an existing pattern fits.';
      return {
        description: 'Create and validate a Sintheto v1 JSON blueprint.',
        messages: [{
          role: 'user',
          content: {
            type: 'text',
            text: 'Create a Sintheto version 1 JSON blueprint for this goal: ' + args.goal.trim() + '\n' +
              '1. Call sintheto_get_catalog first so you only use installed block types and fields.\n' +
              '2.' + starterNote + '\n' +
              '3. Validate your draft with sintheto_validate_blueprint before presenting or saving it.\n' +
              '4. Offer a preview. After the author approves a save, use sintheto_save_blueprint if a workspace directory is configured. Use a new ID unless replacing a specifically reviewed revision.'
          }
        }]
      };
    }
    if (name === 'remix-sintheto-app') {
      if (typeof args.change !== 'string' || !args.change.trim()) {
        throw new JsonRpcError(-32602, 'Prompt remix-sintheto-app requires change.');
      }
      const sourceNote = typeof args.starter === 'string' && args.starter.trim()
        ? 'Load starter "' + args.starter.trim() + '" with sintheto_get_starter.'
        : typeof args.appId === 'string' && args.appId.trim()
          ? 'Inspect workspace app "' + args.appId.trim() + '" via sintheto_list_workspace_apps and read its blueprint file.'
          : 'Inspect starters (sintheto_list_starters) or workspace apps (sintheto_list_workspace_apps) to load the baseline blueprint.';
      return {
        description: 'Safely modify, diff, rehearse, and preview a Sintheto blueprint.',
        messages: [{
          role: 'user',
          content: {
            type: 'text',
            text: 'Apply this change cleanly while keeping identifiers stable: ' + args.change.trim() + '\n' +
              '1. ' + sourceNote + '\n' +
              '2. Validate the edited blueprint against the original base with sintheto_validate_blueprint so any breaking migration is caught.\n' +
              '3. Run sintheto_rehearse_workflow when numeric workflow thresholds change, then open a loopback preview with sintheto_preview_blueprint.\n' +
              '4. Save only after author approval, using the fingerprint of the base you actually reviewed. If it changed, show a fresh diff before asking again.'
          }
        }]
      };
    }
    throw new JsonRpcError(-32602, 'Unknown prompt: ' + name);
  }

  async function handleMessage(raw) {
    let message;
    if (typeof raw === 'string') {
      if (Buffer.byteLength(raw, 'utf8') > maxMessageBytes) {
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds 1 MiB limit.' } };
      }
      try { message = JSON.parse(raw); }
      catch { return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; }
    } else {
      message = raw;
    }

    if (!isPlainObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      const responseId = isPlainObject(message) && validId(message.id) ? message.id : null;
      return { jsonrpc: '2.0', id: responseId, error: { code: -32600, message: 'Invalid Request' } };
    }

    const isNotification = !Object.hasOwn(message, 'id') || message.id === undefined;
    if (isNotification) return null;
    if (!validId(message.id)) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request id' } };
    }

    try {
      let result;
      const params = message.params;
      switch (message.method) {
        case 'initialize': {
          const requested = isPlainObject(params) ? params.protocolVersion : undefined;
          const protocolVersion = supportedVersions.includes(requested) ? requested : '2025-03-26';
          result = {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false }
            },
            serverInfo: { name: 'sintheto', version }
          };
          break;
        }
        case 'ping':
          result = {};
          break;
        case 'tools/list':
          result = { tools: toolDefinitions };
          break;
        case 'tools/call':
          if (!isPlainObject(params) || typeof params.name !== 'string') {
            throw new JsonRpcError(-32602, 'tools/call requires params.name.');
          }
          result = await callTool(params.name, params.arguments);
          break;
        case 'resources/list':
          result = { resources: resourceDefinitions };
          break;
        case 'resources/read':
          if (!isPlainObject(params) || typeof params.uri !== 'string') {
            throw new JsonRpcError(-32602, 'resources/read requires params.uri.');
          }
          result = await readResource(params.uri);
          break;
        case 'prompts/list':
          result = { prompts: promptDefinitions };
          break;
        case 'prompts/get':
          if (!isPlainObject(params) || typeof params.name !== 'string') {
            throw new JsonRpcError(-32602, 'prompts/get requires params.name.');
          }
          result = getPrompt(params.name, params.arguments);
          break;
        default:
          throw new JsonRpcError(-32601, 'Method not found: ' + message.method);
      }
      return { jsonrpc: '2.0', id: message.id, result };
    } catch (error) {
      if (error instanceof JsonRpcError) {
        return {
          jsonrpc: '2.0',
          id: message.id,
          error: { code: error.code, message: error.message, ...(error.data !== undefined ? { data: error.data } : {}) }
        };
      }
      return { jsonrpc: '2.0', id: message.id, error: { code: -32603, message: error?.message || 'Internal error' } };
    }
  }

  return Object.freeze({
    handleMessage,
    close: stopPreview
  });
}

export function serveMcpStdio({
  registry,
  appsDir,
  rehearseIntegrations = false,
  input = process.stdin,
  output = process.stdout,
  errorOutput = process.stderr
} = {}) {
  const server = createMcpServer({ registry, appsDir, rehearseIntegrations });
  let buffer = Buffer.alloc(0);
  let queue = Promise.resolve();
  let closing = false;

  const enqueueLine = rawLine => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      const response = await server.handleMessage(trimmed);
      if (response) output.write(JSON.stringify(response) + '\n');
    }).catch(error => {
      errorOutput?.write?.('Sintheto MCP error: ' + (error?.message || String(error)) + '\n');
    });
  };

  return new Promise((resolvePromise, rejectPromise) => {
    const shutdown = () => {
      if (closing) return;
      closing = true;
      cleanupSignals();
      queue.then(() => server.close()).then(resolvePromise, rejectPromise);
    };
    const onSignal = () => {
      if (typeof input.destroy === 'function' && !input.destroyed) input.destroy();
      shutdown();
    };
    const cleanupSignals = () => {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    };
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);

    input.on('data', chunk => {
      const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      buffer = buffer.length ? Buffer.concat([buffer, piece]) : piece;
      let newlineIndex;
      while ((newlineIndex = buffer.indexOf(0x0a)) !== -1) {
        const lineBuf = buffer.subarray(0, newlineIndex);
        buffer = buffer.subarray(newlineIndex + 1);
        if (lineBuf.length > maxMessageBytes) {
          queue = queue.then(() => {
            output.write(JSON.stringify({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32600, message: 'Message exceeds 1 MiB limit.' }
            }) + '\n');
          });
        } else {
          enqueueLine(lineBuf.toString('utf8'));
        }
      }
      if (buffer.length > maxMessageBytes) {
        buffer = Buffer.alloc(0);
        queue = queue.then(() => {
          output.write(JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Message exceeds 1 MiB limit.' }
          }) + '\n');
        });
      }
    });

    input.once('end', () => {
      if (buffer.length) {
        if (buffer.length <= maxMessageBytes) enqueueLine(buffer.toString('utf8'));
        buffer = Buffer.alloc(0);
      }
      shutdown();
    });
    input.once('close', shutdown);
    input.once('error', error => {
      cleanupSignals();
      server.close().finally(() => rejectPromise(error));
    });
    input.resume?.();
  });
}
