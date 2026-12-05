import { pagePath } from './application.mjs';
import { fail, id, list, shape } from './validation.mjs';

const stateKey = key => 'selection:' + key;
const recordId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function validateSelections(page, entities, at) {
  const definitions = new Map();
  if (!Object.hasOwn(page, 'selections')) return definitions;
  list(page.selections, at + '.selections');
  for (const [index, selection] of page.selections.entries()) {
    const location = at + '.selections[' + index + ']';
    shape(selection, ['id', 'entity'], location);
    id(selection.id, location + '.id'); id(selection.entity, location + '.entity');
    if (!entities.has(selection.entity)) fail(location + ': selection entity must be declared in this app');
    if (definitions.has(selection.id)) fail(location + ': duplicate selection id');
    definitions.set(selection.id, selection);
  }
  return definitions;
}

// A URL is the source of truth for this local app's per-page selection state.
// Capabilities share the declared binding, not another capability's module.
export function createPageState({ appId, appPrefix, page, query, readEntity }) {
  const definitions = new Map((page.selections ?? []).map(selection => [selection.id, selection]));
  const cache = new Map();
  const ensure = key => {
    const definition = definitions.get(key);
    if (!definition) throw new Error('Unregistered page selection: ' + key);
    return definition;
  };
  const route = pagePath(appId, page.id, undefined, appPrefix);
  return {
    read(key) {
      const { entity } = ensure(key);
      if (!cache.has(key)) {
        const value = query.get(stateKey(key));
        const id = recordId.test(value ?? '') ? value : null;
        const record = id ? readEntity(entity).find(row => row.id === id) : undefined;
        cache.set(key, { id, entity, record });
      }
      return cache.get(key);
    },
    href(key, id) {
      ensure(key);
      const parameters = new URLSearchParams(query);
      if (id === null) parameters.delete(stateKey(key));
      else {
        if (!recordId.test(id)) throw new Error('Invalid record ID for selection');
        parameters.set(stateKey(key), id);
      }
      return route + (parameters.size ? '?' + parameters : '');
    }
  };
}
