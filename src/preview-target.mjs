import { isDeepStrictEqual } from 'node:util';
import { appPages, walkBlocks } from './application.mjs';
import { exportCatalog } from './catalog.mjs';

export const targetCatalogByteLimit = 512 * 1024;
const slug = /^[a-z][a-z0-9-]{0,47}$/;
const schemaPath = /^#\/\$defs\/([A-Za-z][\w-]{0,100})$/;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const versionLabel = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100;
const wrongCatalog = () => new Error('Choose a valid version 1 Sintheto target catalog (up to 512 KiB).');

function snapshotTarget(target) {
  if (!object(target)) throw wrongCatalog();
  const { catalog, roles } = target;
  let copy;
  try {
    const raw = JSON.stringify(catalog);
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > targetCatalogByteLimit) throw wrongCatalog();
    copy = JSON.parse(raw);
  } catch { throw wrongCatalog(); }
  if (copy?.catalogVersion !== 1 || !Number.isInteger(copy.definitionVersion) ||
      !versionLabel(copy.runtimeVersion) || !object(copy.schema?.$defs) ||
      !Array.isArray(copy.capabilities) || copy.capabilities.length > 500) throw wrongCatalog();
  const capabilityTypes = new Set();
  for (const entry of copy.capabilities) {
    if (!object(entry) || typeof entry.type !== 'string' || !slug.test(entry.type) || capabilityTypes.has(entry.type) ||
        !versionLabel(entry.provider) || (entry.version !== null && !versionLabel(entry.version)) ||
        !['declared', 'runtime-only'].includes(entry.signature) || typeof entry.action !== 'boolean' ||
        typeof entry.nested !== 'boolean' || !schemaPath.test(entry.schemaRef)) throw wrongCatalog();
    capabilityTypes.add(entry.type);
  }
  if (roles !== undefined && (!Array.isArray(roles) || roles.length > 100 ||
      roles.some(role => typeof role !== 'string' || !slug.test(role)) || new Set(roles).size !== roles.length)) {
    throw new Error('Target roles must be a JSON list of up to 100 distinct lowercase role IDs.');
  }
  return { catalog: copy, roles: roles === undefined ? null : new Set(roles) };
}

function collectSchema(catalog, root) {
  const nodes = new Map();
  const pending = [root];
  while (pending.length) {
    const ref = pending.pop();
    // Nested blocks are compared from the actual blueprint, not from every registered block type.
    if (ref === '#/$defs/block' || nodes.has(ref)) continue;
    const name = schemaPath.exec(ref)?.[1];
    const definitions = catalog.schema.$defs;
    if (!name || !Object.hasOwn(definitions, name)) return null;
    const definition = definitions[name];
    nodes.set(ref, definition);
    const children = [definition];
    while (children.length) {
      const node = children.pop();
      if (!node || typeof node !== 'object') continue;
      if (typeof node.$ref === 'string') pending.push(node.$ref);
      for (const value of Object.values(node)) if (value && typeof value === 'object') children.push(value);
    }
  }
  return nodes;
}

export function createPreviewTargetCheck(target, registry) {
  if (target === undefined) return () => null;
  const { catalog, roles } = snapshotTarget(target);
  const preview = exportCatalog(registry);
  const installed = new Map(catalog.capabilities.map(entry => [entry.type, entry]));
  const expected = new Map(preview.capabilities.map(entry => [entry.type, entry]));
  const assessed = new Map();

  function compare(type) {
    if (assessed.has(type)) return assessed.get(type);
    const local = expected.get(type);
    const remote = installed.get(type);
    let reason;
    if (!remote) reason = 'This capability is missing. Enable it on the target or replace the block.';
    else if (remote.provider !== local.provider || remote.version !== local.version) {
      reason = 'Provider or version differs (preview: ' + local.provider + ' ' + (local.version ?? 'unversioned') +
        '; target: ' + remote.provider + ' ' + (remote.version ?? 'unversioned') + '). Match the versions or validate with the target runtime.';
    } else if (remote.action !== local.action || remote.nested !== local.nested) {
      reason = 'Action or nesting support differs. Check the block against the target capability.';
    } else if (remote.signature !== 'declared') {
      reason = 'The target does not declare a schema. Validate with the target runtime.';
    } else {
      const left = collectSchema(preview, local.schemaRef);
      const right = collectSchema(catalog, remote.schemaRef);
      if (!left || !right || !isDeepStrictEqual(left, right)) {
        reason = 'The declared schema differs or could not be compared. Check the block fields against the target catalog.';
      }
    }
    assessed.set(type, reason);
    return reason;
  }

  return app => {
    const issues = [];
    const requiredRoles = new Set([...(app.access?.readRoles ?? []), ...(app.access?.writeRoles ?? [])]);
    if (catalog.definitionVersion !== app.version) issues.push({
      label: 'Blueprint version', reason: 'Target expects version ' + catalog.definitionVersion +
        '; this blueprint uses version ' + app.version + '. Use a matching target or migrate the blueprint.'
    });
    const types = new Map();
    for (const page of appPages(app)) {
      for (const { block } of walkBlocks(page.blocks, registry)) {
        if (!types.has(block.type)) types.set(block.type, new Set());
        types.get(block.type).add(page.id);
        if (block.type === 'workflow') {
          for (const role of [...(block.access?.submitRoles ?? []), ...(block.access?.reviewRoles ?? [])]) requiredRoles.add(role);
        }
      }
    }
    for (const [type, pages] of types) {
      const reason = compare(type);
      if (reason) issues.push({ label: type + ' · ' + [...pages].join(', '), reason });
    }
    let roleCheck;
    if (roles) {
      const missing = [...requiredRoles].filter(role => !roles.has(role));
      roleCheck = { present: [...requiredRoles].filter(role => roles.has(role)), missing };
      if (missing.length) issues.push({ label: 'Roles', reason: 'Not listed by the target: ' + missing.join(', ') +
        '. Configure the role mapping on the target or update the blueprint access rules.' });
    } else if (requiredRoles.size) issues.push({
      label: 'Roles not checked', reason: 'Supply a target role list to compare the draft’s access requirements.'
    });
    return { version: catalog.runtimeVersion, issues, roles: roleCheck };
  };
}
