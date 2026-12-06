import { studioPath } from './application.mjs';
import { validate } from './definition.mjs';
import { esc } from './render.mjs';
import { tokenCss } from './theme.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';
import { fail, maxBlueprintBytes, maxBlueprintLabelLength, text } from './validation.mjs';
import { workflowComparisonLabels } from './workflow-rules.mjs';

export const repairPath = studioPath + '/repair';
const importLink = studioPath + '#studio-import';
const catalogLink = '/__sintheto/catalog';

export function inspectStudioImport(definition, registry) {
  try {
    if (Buffer.byteLength(JSON.stringify(definition)) > maxBlueprintBytes) fail('The repaired blueprint exceeds 128 KiB.');
    validate(definition, registry);
    return null;
  } catch (error) {
    return { message: error.message, path: error.path, code: error.code, capability: error.capability };
  }
}

const locations = path => typeof path === 'string' && /^(?:app\.|pages\[|blocks\[|entities\[)/.test(path) ?
  (path.replace(/^app\./, '').match(/[a-zA-Z][a-zA-Z0-9]*|\d+/g) ?? []).map(part => /^\d+$/.test(part) ? Number(part) : part) : [];
const at = (value, path) => path.reduce((node, key) =>
  node && typeof node === 'object' && Object.hasOwn(node, key) ? node[key] : undefined, value);

function choices(items, labelKey, filter = () => true) {
  if (!Array.isArray(items)) return [];
  return [...new Map(items.filter(item => item && typeof item === 'object' &&
    typeof item.id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(item.id) && filter(item))
    .map(item => [item.id, typeof item[labelKey] === 'string' && item[labelKey].trim() ? item[labelKey].slice(0, 200) : item.id]))];
}

function control(definition, issue) {
  const path = locations(issue.path);
  if (!path.length) return null;
  const property = path.at(-1);
  const parent = at(definition, path.slice(0, -1));
  if (!parent || typeof parent !== 'object' || Array.isArray(parent)) return null;
  if (issue.code === 'unsupported-capability' && property === 'type' && ['blocks', 'pages'].includes(path[0])) {
    return { path: path.slice(0, -1), label: 'Replace with text', mode: 'replace-block' };
  }
  if (issue.code === 'invalid-text' && ['title', 'heading', 'label'].includes(property)) {
    return { path, label: { title: 'Title', heading: 'Heading', label: 'Label' }[property], mode: 'text' };
  }
  if (issue.code === 'page-reference' || issue.code === 'entity-reference') {
    const pages = issue.code === 'page-reference';
    const options = pages ?
      (Array.isArray(definition.pages) ? choices(definition.pages, 'title', page => !Object.hasOwn(page, 'recordSource')) : [['home', definition.title ?? 'Home']]) :
      choices(definition.entities, 'label');
    if (options.length) return { path, label: pages ? 'Destination page' : 'Related record type', mode: 'select', options };
  }
  if (issue.code === 'workflow-comparison') {
    return { path, label: 'Comparison', mode: 'select', options: Object.entries(workflowComparisonLabels) };
  }
  if (issue.code === 'workflow-number-field') {
    const workflow = at(definition, path.slice(0, path.indexOf('events')));
    const options = choices(workflow?.numberFields, 'label');
    if (options.length) return { path, label: 'Number field', mode: 'select', options };
  }
  return null;
}

export function applyStudioRepair(definition, issue, value) {
  const change = control(definition, issue);
  if (!change) fail('Choose a correction offered on the repair screen.');
  const updated = structuredClone(definition);
  const { mode, path } = change;
  const parent = at(updated, path.slice(0, -1));
  const key = path.at(-1);
  if (mode === 'replace-block') {
    if (!Array.isArray(parent) || !Number.isInteger(key)) fail('This component cannot be replaced here.');
    parent[key] = { type: 'text', heading: 'Component unavailable',
      body: issue.capability ? 'This component requires the ' + issue.capability.slice(0, 200) + ' capability.' :
        'This part of the original blueprint has no supported component type.' };
  } else {
    const input = value?.trim();
    if (mode === 'text') text(input, change.label);
    else if (!change.options.some(([option]) => option === input)) fail('Choose an available ' + change.label.toLowerCase() + '.');
    parent[key] = input;
  }
  return updated;
}

function issueSummary(definition, issue, offer) {
  const path = locations(issue.path);
  const page = path[0] === 'pages' ? at(definition, path.slice(0, 2)) : null;
  const pageTitle = page && [page.title, page.id].find(value => typeof value === 'string' && value.trim());
  const place = (pageTitle ? '<p>Page <strong>' + esc(pageTitle.slice(0, 200)) + '</strong></p>' : '') +
    (issue.path ? '<p>Blueprint location <code>' + esc(issue.path) + '</code></p>' : '');
  const messages = {
    'unsupported-capability': issue.capability ? 'This Studio does not have the “' + issue.capability.slice(0, 200) + '” capability.' :
      'This component needs a supported type.',
    'unsupported-version': 'Studio imports version 1 blueprints. Export a version 1 blueprint from its source and choose the file again.',
    'page-reference': 'This shortcut points to a page that is missing or requires a record.',
    'entity-reference': 'This relationship points to a record type that is missing.',
    'workflow-comparison': 'Choose a supported comparison for this workflow rule.',
    'workflow-number-field': 'This rule refers to a number field that is missing.',
    'invalid-text': offer?.mode === 'text' ? 'Enter a ' + offer.label.toLowerCase() + ' with up to ' + maxBlueprintLabelLength + ' characters.' : issue.message
  };
  return '<section class="issue" aria-labelledby="issue-title"><h2 id="issue-title">What needs attention</h2>' +
    '<p>' + esc(messages[issue.code] ?? issue.message) + '</p>' + place + '</section>';
}

const css = `
  :root{color-scheme:light;${tokenCss(lightPalette)}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.55 ${uiFont}}
  a{color:var(--sin-accent-text);text-underline-offset:.2em}
  :focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
  header{background:var(--sin-surface);border-bottom:1px solid var(--sin-border)}
  .wrap{width:min(100% - 2rem,48rem);margin-inline:auto}
  header .wrap{display:flex;align-items:center;justify-content:space-between;gap:.75rem;min-height:4rem}
  .brand{display:flex;align-items:center;gap:.55rem;color:inherit;text-decoration:none;font-weight:740}
  .brand svg{width:2rem;height:2rem}
  main{padding-block:clamp(1.4rem,4vw,3rem) 3rem}
  h1,h2{margin:0;line-height:1.15;overflow-wrap:anywhere}
  h1{font-size:clamp(2rem,5vw,3.25rem);letter-spacing:-.05em}
  h2{font-size:1.17rem;letter-spacing:-.02em}
  p{margin:.5rem 0 1rem;overflow-wrap:anywhere}
  .muted{color:var(--sin-muted)}
  section{margin:0 0 .85rem;padding:1rem 1.2rem;background:var(--sin-surface);border:1px solid var(--sin-border);border-radius:var(--sin-radius)}
  .issue{border-inline-start:4px solid #a67d4e}
  section p:last-child{margin-bottom:0}
  label{display:block;font-weight:650}
  input:not([type=hidden]),select{display:block;width:100%;margin:.38rem 0 .8rem;padding:.55rem .7rem;border:1px solid var(--sin-input-border);border-radius:.5rem;font:inherit;background:var(--sin-surface);color:var(--sin-text)}
  button,.button{min-height:2.65rem;display:inline-flex;align-items:center;padding:.5rem .8rem;border:1px solid var(--sin-accent);border-radius:.55rem;background:var(--sin-accent);color:#fff;font:inherit;font-weight:680;font-size:.9rem;text-decoration:none;cursor:pointer}
  .repair-diff li{overflow-wrap:anywhere;margin:.5rem 0}.repair-diff code{white-space:pre-wrap}
  .actions{display:flex;gap:.65rem 1rem;flex-wrap:wrap;align-items:center}
`;

export function studioRepairPage({ definition, issue, token, error, diff }) {
  const offer = issue && control(definition, issue);
  const body = issue ? issueSummary(definition, issue, offer) : '<section><h2>Blueprint passed validation</h2>' +
    '<p>Open this blueprint to replace the draft in the editor.</p></section>';
  const editor = offer ? '<section><h2>Repair this issue</h2><form method="post" action="' + repairPath + '">' +
    '<input type="hidden" name="token" value="' + esc(token) + '">' +
    '<input type="hidden" name="operation" value="fix">' +
    (offer.mode === 'replace-block' ? '<p>Replace this component with a text block. Your original file stays unchanged.</p>' :
      '<label for="repair-value">' + esc(offer.label) + '</label>' +
      (offer.mode === 'select' ? '<select id="repair-value" name="value">' + offer.options.map(([value, label]) =>
        '<option value="' + esc(value) + '">' + esc(label) + '</option>').join('') + '</select>' :
        '<input id="repair-value" name="value" maxlength="' + maxBlueprintLabelLength + '" required>')) +
    '<button type="submit">' + (offer.mode === 'replace-block' ? offer.label : 'Apply repair') + '</button></form></section>' : '';
  const review = diff?.entries.length ? '<section class="repair-diff"><h2>Review the repair diff</h2>' +
    '<p>Compared with the original import. These edits are not in the open draft.</p><ul>' +
    diff.entries.map(({ path, before, after }) => '<li><strong>' + esc(path) + '</strong><br><code>' +
      esc(before ?? '(not present)') + '</code> → <code>' + esc(after ?? '(not present)') + '</code></li>').join('') + '</ul>' +
    (diff.truncated ? '<p>Diff abbreviated. Review the complete blueprint before publishing.</p>' : '') + '</section>' : '';
  const open = issue ? '' : '<form method="post" action="' + repairPath + '">' +
    '<input type="hidden" name="token" value="' + esc(token) + '"><input type="hidden" name="operation" value="open">' +
    '<button type="submit">Open repaired blueprint</button></form>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Repair import | Sintheto Studio</title><style>' + css + '</style></head><body><header><div class="wrap">' +
    '<a class="brand" href="' + studioPath + '">' + sinthetoMark + '<span>Sintheto Studio</span></a>' +
    '<a href="' + studioPath + '">Back to Studio</a></div></header><main class="wrap">' +
    '<h1>Repair import</h1><p class="muted">The uploaded blueprint is held separately from the open draft.</p>' +
    (error ? '<p role="alert">' + esc(error) + '</p>' : '') + body + editor + review +
    '<div class="actions">' + open + '<a href="' + importLink + '">Choose another file</a>' +
    '<a href="' + catalogLink + '">Installed capabilities and schema</a></div></main></body></html>';
}
