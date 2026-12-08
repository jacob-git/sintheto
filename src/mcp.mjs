import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, constants, fstatSync, linkSync, lstatSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { appPages, walkBlocks } from './application.mjs';
import { acceptAuthoringResponse, AuthoringMigrationError, createAuthoringRequest } from './authoring.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { exportCatalog } from './catalog.mjs';
import { loadApps, validate } from './definition.mjs';
import { fingerprint } from './fingerprint.mjs';
import { compareBlueprints, createPreviewWorkspace } from './preview.mjs';
import { loadStarter, loadStarterCatalog, loadStarterManifest } from './starter-templates.mjs';
import { inspectStudioImport } from './studio-repair.mjs';
import { id, maxBlueprintBytes } from './validation.mjs';
import { planWorkflowRehearsal, runWorkflowRehearsal } from './workflow-rehearsal.mjs';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };

const supportedVersions = ['2025-06-18', '2025-03-26', '2024-11-05'];
const maxMessageBytes = 512 * 1024;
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
    if (info.size > maxBlueprintBytes) throw new Error('Target blueprint exceeds the 128 KiB limit.');
    const bytes = Buffer.alloc(maxBlueprintBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(file, bytes, length, bytes.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length > maxBlueprintBytes) throw new Error('Target blueprint exceeds the 128 KiB limit.');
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
    description: 'List validated JSON blueprints currently present in the configured --apps-dir folder.',
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'sintheto_save_blueprint',
    title: 'Save blueprint to workspace',
    description: 'Create a new blueprint or replace a reviewed workspace revision by fingerprint. Existing files are never overwritten implicitly.',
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
    const issue = inspectStudioImport(input, registry);
    if (issue) return { ok: false, error: issue };
    try {
      return { ok: true, app: validate(structuredClone(input), registry) };
    } catch (error) {
      return { ok: false, error: { message: error.message } };
    }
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
        const { apps, errors } = await loadApps(resolvedAppsDir, registry);
        return toolResult({
          configured: true,
          appsDir: resolvedAppsDir,
          apps: [...apps.values()].map(app => ({
            id: app.id,
            title: app.title,
            version: app.version,
            fingerprint: fingerprint(app)
          })),
          errors
        });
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
        const content = JSON.stringify(candidate.app, null, 2) + '\n';
        const bytes = Buffer.byteLength(content, 'utf8');
        if (bytes > maxBlueprintBytes) {
          return toolResult({ error: 'Serialized blueprint exceeds the 128 KiB limit.' }, true);
        }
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
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message exceeds 512 KiB limit.' } };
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
              error: { code: -32600, message: 'Message exceeds 512 KiB limit.' }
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
            error: { code: -32600, message: 'Message exceeds 512 KiB limit.' }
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
