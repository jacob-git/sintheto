import { lstatSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { createAppServer } from './server.mjs';
import { loadApps } from './definition.mjs';
import { createFileStorage } from './storage.mjs';
import { id } from './validation.mjs';

function ownedDirectory(path) {
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error('Tenant paths must be directories, not symbolic links: ' + path);
  return path;
}

function scopedRegistries(registry, grants) {
  if (!grants || typeof grants !== 'object' || Array.isArray(grants)) {
    throw new TypeError('Connector grants must map app IDs to lists of operations');
  }
  const noConnectors = Object.freeze({ get: registry.get, getConnector: () => undefined });
  const apps = new Map();
  for (const [app, allow] of Object.entries(grants)) {
    id(app, 'grant app ID');
    if (!Array.isArray(allow)) throw new TypeError('Connector grants require operation lists');
    const connectors = new Map();
    for (const entry of allow) {
      if (typeof entry !== 'string' || !/^[a-z][a-z0-9-]{0,47}\.[a-z][a-z0-9-]{0,47}$/.test(entry)) {
        throw new TypeError('Use connector.operation in a connector grant');
      }
      const [name, operation] = entry.split('.');
      const connector = registry.getConnector(name);
      if (!connector || !Object.hasOwn(connector.operations, operation)) throw new Error('Connector grant is not installed: ' + entry);
      if (!connectors.has(name)) connectors.set(name, { ...connector, operations: Object.create(null) });
      connectors.get(name).operations[operation] = connector.operations[operation];
    }
    for (const connector of connectors.values()) {
      Object.freeze(connector.operations);
      Object.freeze(connector);
    }
    apps.set(app, Object.freeze({ get: registry.get, getConnector: name => connectors.get(name) }));
  }
  return app => apps.get(app) ?? noConnectors;
}

function boundedLimit(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(name + ' must be an integer from ' + min + ' to ' + max);
  }
  return value;
}

function positiveLimit(value, name, max) {
  return boundedLimit(value, name, 1, max);
}

/**
 * Embed one runtime per host-provisioned tenant. The host controls the storage
 * root, listener, capability setup, and verified membership resolver.
 */
export function createTenantServer({ root, tenantId, authenticate, configure }) {
  id(tenantId, 'tenant ID');
  if (typeof root !== 'string' || !root.trim()) throw new TypeError('A host-controlled tenant root is required');
  if (typeof authenticate !== 'function') throw new TypeError('A host tenant membership resolver is required');
  if (configure !== undefined && typeof configure !== 'function') throw new TypeError('Tenant configure must be a function');
  const rootPath = resolve(root);
  mkdirSync(rootPath, { recursive: true, mode: 0o700 });
  const tenantPath = ownedDirectory(join(rootPath, tenantId));
  const directory = ownedDirectory(join(tenantPath, 'apps'));
  const dataDirectory = ownedDirectory(join(tenantPath, 'records'));
  for (const child of ['entities', 'receipts']) ownedDirectory(join(dataDirectory, child));
  const registry = createBuiltinRegistry();
  const options = configure?.(registry, tenantId) ?? {};
  if (typeof options.then === 'function') throw new TypeError('Tenant configure must complete synchronously');
  const { assets, renderers, theme, connectorGrants = {}, limits = {}, workflow, onDiagnostic } = options;
  const maxFiles = positiveLimit(limits.apps ?? 50, 'apps', 500);
  const maxRows = positiveLimit(limits.rowsPerCollection ?? 1000, 'rowsPerCollection', 50_000);
  const maxBytes = positiveLimit(limits.bytesPerCollection ?? 1024 * 1024, 'bytesPerCollection', 16 * 1024 * 1024);
  const maxRequests = positiveLimit(limits.activeRequests ?? 16, 'activeRequests', 256);
  const maxReceipts = positiveLimit(limits.receipts ?? 2_000, 'receipts', 20_000);
  const maxReceiptBytes = positiveLimit(limits.receiptBytes ?? 8 * 1024 * 1024, 'receiptBytes', 64 * 1024 * 1024);
  const requestTimeoutMs = boundedLimit(limits.requestTimeoutMs ?? 15_000, 'requestTimeoutMs', 50, 300_000);
  const workerTimeoutMs = boundedLimit(limits.workerTimeoutMs ?? 15_000, 'workerTimeoutMs', 50, 300_000);
  const registryForApp = scopedRegistries(registry, connectorGrants);
  const storage = createFileStorage(dataDirectory, { maxRows, maxBytes, maxReceipts, maxReceiptBytes });
  return createAppServer({
    directory, registry, assets, renderers, theme, registryForApp, maxRequests, storage,
    workflow, onDiagnostic, requestTimeoutMs, workerTimeoutMs,
    getDefinitions: () => loadApps(directory, registry, { registryForApp, maxFiles }),
    requireIdentity: true,
    authenticate: async (req, ctx) => {
      const membership = await authenticate(req, tenantId, ctx);
      if (membership?.tenantId !== tenantId) return null;
      return membership.actor;
    }
  });
}
