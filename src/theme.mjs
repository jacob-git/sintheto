import { lightPalette as defaults } from './ui-design.mjs';
const presets = new Map([
  ['light', { scheme: 'light', tokens: defaults }],
  ['midnight', { scheme: 'dark', tokens: {
    canvas: '#101525', surface: '#192237', text: '#f2f4ff', muted: '#c0cbe2',
    border: '#465675', inputBorder: '#8c9bbb', accent: '#b6a8ff',
    accentSurface: '#322858', accentText: '#f2eeff', focus: '#d4caff',
    successSurface: '#133829', successText: '#86efac',
    warningSurface: '#3f2b0d', warningText: '#fcd34d',
    dangerSurface: '#451822', dangerText: '#fda4af',
    radius: 16
  } }]
]);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function tokenMap(input, label, component = false) {
  if (!object(input)) throw new Error(label + ' must be an object.');
  const clean = {};
  for (const [key, value] of Object.entries(input)) {
    if ((!Object.hasOwn(defaults, key) && key !== 'navigationSurface') ||
        (component && ['canvas', 'navigationSurface'].includes(key))) throw new Error(label + ': unknown token ' + key);
    if (key === 'radius' ? !(Number.isInteger(value) && value >= 0 && value <= 32) :
      !(typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))) {
      throw new Error(label + ': invalid value for ' + key);
    }
    clean[key] = value;
  }
  return clean;
}
export function createTheme(spec = 'light', registry) {
  if (typeof spec === 'string') spec = { base: spec };
  if (!object(spec) || Object.keys(spec).some(key => !['base', 'tokens', 'components', 'typography', 'density'].includes(key))) {
    throw new Error('Theme must be a preset name or an object with base, tokens, components, typography and density.');
  }
  const base = presets.get(Object.hasOwn(spec, 'base') ? spec.base : 'light');
  if (!base) throw new Error('Unknown theme preset; use light or midnight.');
  const { typography = 'system', density = 'comfortable' } = spec;
  if (!['system', 'humanist', 'editorial'].includes(typography)) throw new Error('Theme typography must be system, humanist or editorial.');
  if (!['comfortable', 'compact'].includes(density)) throw new Error('Theme density must be comfortable or compact.');
  const tokens = Object.freeze({ ...base.tokens, ...tokenMap(Object.hasOwn(spec, 'tokens') ? spec.tokens : {}, 'Theme tokens') });
  const components = new Map();
  const overrides = Object.hasOwn(spec, 'components') ? spec.components : {};
  if (!object(overrides)) throw new Error('Theme components must be an object.');
  for (const [type, values] of Object.entries(overrides)) {
    if (!registry?.get(type)) throw new Error('Theme component is not registered: ' + type);
    components.set(type, Object.freeze(tokenMap(values, 'Theme component ' + type, true)));
  }
  return Object.freeze({ scheme: base.scheme, typography, density, tokens, componentTokens: type => components.get(type) });
}
export const defaultTheme = createTheme();
export function tokenCss(tokens) {
  return Object.entries(tokens).map(([key, value]) =>
    '--sin-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()) + ':' +
    value + (key === 'radius' ? 'px' : '')).join(';');
}
