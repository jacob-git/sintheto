const slug = /^[a-z][a-z0-9-]{0,47}$/;
export function fail(message) { throw new Error(message); }
export function shape(value, keys, at) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(at + ' must be a map');
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(at + ': unknown key ' + key);
}
export function text(value, at, limit = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    fail(at + ' must be a non-empty string up to ' + limit + ' characters');
  }
}
export function id(value, at) {
  if (typeof value !== 'string' || !slug.test(value)) fail(at + ' must be a lowercase slug');
}
export function list(value, at) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    fail(at + ' must be a list of 1 to 100 entries');
  }
}
