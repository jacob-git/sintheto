const slots = new Set(['entityTableV1']);

export function createPresentation(renderers = {}) {
  if (!renderers || typeof renderers !== 'object' || Array.isArray(renderers)) {
    throw new TypeError('Presentation renderers must be a map.');
  }
  const active = new Map();
  for (const [slot, renderer] of Object.entries(renderers)) {
    if (!slots.has(slot) || typeof renderer !== 'function') {
      throw new TypeError('Unknown presentation slot or invalid renderer: ' + slot);
    }
    active.set(slot, renderer);
  }
  return Object.freeze({
    render(slot, fallback, model, helpers) {
      const markup = (active.get(slot) ?? fallback)(model, helpers);
      if (typeof markup !== 'string' || markup.trim() === '') {
        throw new TypeError('Presentation renderer must return non-empty HTML: ' + slot);
      }
      return markup;
    }
  });
}
export const defaultPresentation = createPresentation();
