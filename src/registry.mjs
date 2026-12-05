import { id } from './validation.mjs';

// The host assembles this registry in code. App definitions can only select existing entries.
export function createCapabilityRegistry() {
  const entries = new Map();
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
        scripts: Object.freeze([...scripts])
      }));
      return registry;
    },
    get(type) { return entries.get(type); }
  };
  return Object.freeze(registry);
}
