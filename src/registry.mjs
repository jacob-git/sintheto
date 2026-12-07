import { defineConnector } from './connectors.mjs';
import { id } from './validation.mjs';

// The host assembles this registry in code. App definitions can only select existing entries.
export function createCapabilityRegistry() {
  const entries = new Map();
  const connectors = new Map();
  const packs = new Map();
  const registry = {
    register(type, capability) {
      id(type, 'capability type');
      if (entries.has(type)) throw new Error('Duplicate capability type: ' + type);
      if (typeof capability?.validate !== 'function' || typeof capability.render !== 'function') {
        throw new TypeError('A capability requires validate and render functions: ' + type);
      }
      for (const method of ['action', 'children', 'validateLinks', 'tick']) {
        if (capability[method] !== undefined && typeof capability[method] !== 'function') {
          throw new TypeError('A capability ' + method + ' must be a function: ' + type);
        }
      }
      const scripts = capability.scripts ?? [];
      if (!Array.isArray(scripts) || scripts.some(path => typeof path !== 'string' || !/^\/__sintheto\/[a-z0-9.-]+\.mjs$/.test(path))) {
        throw new TypeError('Capability scripts require local module paths: ' + type);
      }
      entries.set(type, Object.freeze({
        validate: capability.validate,
        render: capability.render,
        action: capability.action,
        children: capability.children,
        validateLinks: capability.validateLinks,
        tick: capability.tick,
        scripts: Object.freeze([...scripts]),
        catalog: capability.catalog === undefined ? undefined : JSON.stringify(capability.catalog)
      }));
      return registry;
    },
    catalogEntries() {
      return [...entries.keys()].sort().map(type => {
        const entry = entries.get(type);
        return { type, action: !!entry.action, nested: !!entry.children,
          metadata: entry.catalog ? JSON.parse(entry.catalog) : undefined };
      });
    },
    catalogConnectors() {
      return [...connectors.keys()].sort().map(name => {
        const { operations, permissions } = connectors.get(name);
        return { name, permissions, operations: Object.fromEntries(Object.keys(operations).sort().map(key => [key, {
          mode: operations[key].mode,
          maxRows: operations[key].maxRows,
          timeoutMs: operations[key].timeoutMs,
          input: operations[key].input,
          ...(operations[key].rows ? { rows: operations[key].rows } : { result: operations[key].result })
        }])) };
      });
    },
    get(type) { return entries.get(type); },
    getConnector(name) { return connectors.get(name); },
    installedPacks() { return [...packs.values()]; },
    installPack(pack, allowed = []) {
      id(pack?.id, 'capability pack id');
      if (typeof pack.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pack.version)) {
        throw new Error('Capability pack needs an exact version');
      }
      if (packs.has(pack.id)) throw new Error('Capability pack already installed: ' + pack.id);
      const pendingCapabilities = Object.entries(pack.capabilities ?? {});
      const pendingConnectors = Object.entries(pack.connectors ?? {}).map(([name, value]) => defineConnector(name, value));
      if (!pendingCapabilities.length && !pendingConnectors.length) throw new Error('Capability pack is empty: ' + pack.id);

      const permissions = [...new Set(pendingConnectors.flatMap(entry => entry.permissions))];
      const allowedSet = new Set(allowed);
      for (const permission of permissions) {
        if (!allowedSet.has(permission)) throw new Error('Permission not granted to ' + pack.id + ': ' + permission);
      }
      const scratch = createCapabilityRegistry();
      for (const [name, value] of pendingCapabilities) {
        if (entries.has(name)) throw new Error('Duplicate capability type: ' + name);
        scratch.register(name, value);
      }
      for (const entry of pendingConnectors) {
        if (connectors.has(entry.name)) throw new Error('Duplicate connector: ' + entry.name);
      }

      for (const [name] of pendingCapabilities) entries.set(name, scratch.get(name));
      for (const entry of pendingConnectors) connectors.set(entry.name, entry);
      packs.set(pack.id, Object.freeze({ id: pack.id, version: pack.version, permissions: Object.freeze(permissions) }));
      return registry;
    }
  };
  return Object.freeze(registry);
}
