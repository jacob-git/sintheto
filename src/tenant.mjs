import { lstatSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { createAppServer } from './server.mjs';
import { id } from './validation.mjs';

function ownedDirectory(path) {
  try { mkdirSync(path, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(path).isDirectory()) throw new Error('Tenant paths must be directories, not symbolic links: ' + path);
  return path;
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
  const { assets, renderers, theme } = options;
  return createAppServer({
    directory, dataDirectory, registry, assets, renderers, theme,
    requireIdentity: true,
    authenticate: async req => {
      const membership = await authenticate(req, tenantId);
      if (membership?.tenantId !== tenantId) return null;
      return membership.actor;
    }
  });
}
