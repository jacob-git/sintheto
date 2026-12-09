const slug = /^[a-z][a-z0-9-]{0,47}$/;
export const maxBlueprintBytes = 128 * 1024;
export const maxTranslationLocaleBytes = 128 * 1024;
export const maxTranslationsTotalBytes = 512 * 1024;
export const maxBlueprintTotalBytes = maxBlueprintBytes + maxTranslationsTotalBytes;
export const maxBlueprintLabelLength = 200;
export class ValidationError extends Error {
  constructor(message, { path, code, capability } = {}) {
    super(message);
    this.path = path ?? /^(app(?:\.[a-zA-Z0-9.\[\]]+)?|(?:pages|entities|blocks)\[[0-9]+\][a-zA-Z0-9.\[\]]*)(?=[: ])/u.exec(message)?.[1];
    this.code = code;
    this.capability = capability;
  }
}
export function fail(message, issue) { throw new ValidationError(message, issue); }
export function assertBlueprintSize(app) {
  if (!app || typeof app !== 'object' || Array.isArray(app)) {
    return { structureBytes: 0, translationBytes: 0, totalBytes: 0 };
  }
  const hasTranslationMap = Object.hasOwn(app, 'translations') &&
    app.translations !== null && typeof app.translations === 'object' && !Array.isArray(app.translations);
  const { translations, ...rest } = app;
  const structure = hasTranslationMap ? rest : app;
  const structureBytes = Buffer.byteLength(JSON.stringify(structure) ?? '', 'utf8');
  if (structureBytes > maxBlueprintBytes) {
    fail('definition exceeds 128 KiB', { path: 'app', code: 'size-limit' });
  }
  let translationBytes = 0;
  if (hasTranslationMap) {
    for (const [locale, dict] of Object.entries(translations)) {
      const localeBytes = Buffer.byteLength(JSON.stringify(dict) ?? '', 'utf8');
      if (localeBytes > maxTranslationLocaleBytes) {
        fail('app.translations.' + locale + ' exceeds 128 KiB', {
          path: 'app.translations.' + locale,
          code: 'translation-size-limit'
        });
      }
    }
    translationBytes = Buffer.byteLength(JSON.stringify(translations) ?? '', 'utf8');
    if (translationBytes > maxTranslationsTotalBytes) {
      fail('app.translations exceed 512 KiB', {
        path: 'app.translations',
        code: 'translation-size-limit'
      });
    }
  }
  return { structureBytes, translationBytes, totalBytes: structureBytes + translationBytes };
}
export function shape(value, keys, at) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(at + ' must be a map');
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(at + ': unknown key ' + key);
}
export function text(value, at, limit = maxBlueprintLabelLength) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    fail(at + ' must be a non-empty string up to ' + limit + ' characters', { path: at, code: 'invalid-text' });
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
