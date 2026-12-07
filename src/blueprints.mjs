import { readFileSync } from 'node:fs';
import { appPages, walkBlocks } from './application.mjs';
import { exportCatalog } from './catalog.mjs';
import { esc } from './render.mjs';
import { tokenCss } from './theme.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';

export const blueprintsPath = '/__sintheto/blueprints';
export const blueprintScriptPath = '/__sintheto/blueprint.js';
export const blueprintScript = readFileSync(new URL('./blueprint-client.mjs', import.meta.url), 'utf8');

export function matchBlueprintRoute(pathname, base) {
  if (!pathname.startsWith(base + '/')) return null;
  const match = /^\/([a-z0-9-]+)(\/download)?$/.exec(pathname.slice(base.length));
  return match ? { id: match[1], download: Boolean(match[2]) } : null;
}

export function blueprintDownload(app) {
  return { status: 200, body: JSON.stringify(app, null, 2) + '\n', headers: {
    'content-type': 'application/json; charset=utf-8',
    'content-disposition': 'attachment; filename="' + app.id + '.json"'
  } };
}

const jsonId = path => 'json-' + Buffer.from(JSON.stringify(path)).toString('base64url');
const jump = (path, label) => '<a href="#' + jsonId(path) + '">' + esc(label) + '</a>';
const list = items => '<ul>' + items.map(item => '<li>' + item + '</li>').join('') + '</ul>';

function jsonLines(app) {
  const lines = [];
  function print(value, path, indent = '', prefix = '', comma = '') {
    const entries = value && typeof value === 'object' ? Object.entries(value) : [];
    const put = (text, target) => lines.push('<span class="json-line"' +
      (target ? ' id="' + jsonId(path) + '" tabindex="-1"' : '') + '>' +
      (indent ? '<span class="indent">' + indent + '</span>' : '') + esc(text) + '</span>');
    if (!entries.length) {
      put(prefix + JSON.stringify(value) + comma, true);
      return;
    }
    const array = Array.isArray(value);
    put(prefix + (array ? '[' : '{'), true);
    entries.forEach(([key, child], index) => {
      print(child, [...path, array ? Number(key) : key], indent + '  ',
        array ? '' : JSON.stringify(key) + ': ', index === entries.length - 1 ? '' : ',');
    });
    put((array ? ']' : '}') + comma);
  }
  print(app, []);
  return lines.join('\n') + '\n';
}

const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 21 });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 20, minimumFractionDigits: 0 });
const operators = { gt: 'is greater than', gte: 'is at least', lt: 'is below', lte: 'is at most', eq: 'equals' };
const events = { created: 'When a request is submitted', transitioned: 'When the status changes' };
const fieldDescription = (field, type) => field.label + ' (' + type + (field.required ? ', required' : '') + ')';

function workflowGuide(block, path) {
  const states = new Map(block.states.map(state => [state.id, state.label]));
  const fields = ['textFields', 'numberFields', 'referenceFields'].flatMap((key, index) =>
    (block[key] ?? []).map((field, i) => jump([...path, key, i], fieldDescription(field, ['text', 'number', 'reference'][index]))));
  fields.unshift(jump([...path, 'fieldLabel'], block.fieldLabel + ' (text, required)'));
  function condition(when) {
    if (when.op === 'state-is') return 'the status is ' + states.get(when.state);
    if (when.op === 'reference-present' || when.op === 'reference-is') {
      const field = block.referenceFields.find(entry => entry.id === when.field);
      return field.label + (when.op === 'reference-present' ? ' points to an existing record' : ' points to existing record ' + when.value);
    }
    const field = block.numberFields.find(entry => entry.id === when.field);
    const amount = / \(USD\)$/.test(field.label);
    return field.label.replace(/ \(USD\)$/, '') + ' ' + operators[when.op] + ' ' +
      (amount ? dollars : number).format(when.value);
  }
  function rules(actions, parent) {
    return actions.map((action, index) => {
      const rule = [...parent, index];
      if (action.type === 'require') return jump(rule, 'Require that ' + condition(action.when)) + '<small>' + esc(action.message) + '</small>';
      if (action.type === 'set-state') return jump(rule, 'Move to ' + states.get(action.state));
      return jump(rule, 'If ' + condition(action.when)) + list(rules(action.then, [...rule, 'then'])) +
        (action.else ? jump([...rule, 'else'], 'Otherwise') + list(rules(action.else, [...rule, 'else'])) : '');
    });
  }
  const transitions = block.states.map((state, i) => jump([...path, 'states', i], state.label) +
    (state.next?.length ? '<small>Can move to ' + esc(state.next.map(id => states.get(id)).join(', ')) + '</small>' : ''));
  const eventRules = Object.entries(block.events ?? {}).map(([event, actions]) =>
    '<div class="guide-label">' + jump([...path, 'events', event], events[event]) + '</div>' + list(rules(actions, [...path, 'events', event])));
  const durable = block.durable ?? {};
  const automatic = [
    ...(durable.approvalStates ?? []).map((state, i) =>
      jump([...path, 'durable', 'approvalStates', i], 'Require a person to decide in ' + states.get(state))),
    ...(durable.timers ?? []).map((timer, i) => jump([...path, 'durable', 'timers', i],
      'Move from ' + states.get(timer.state) + ' to ' + states.get(timer.next) + ' after ' + number.format(timer.delayMs / 1000) + ' seconds')),
    ...(durable.onEnter ?? []).map((effect, i) => jump([...path, 'durable', 'onEnter', i], 'Write a receipt when the request enters ' + states.get(effect.state)))
  ];
  const restrictions = [];
  if (block.deadline) {
    const policy = block.deadline;
    restrictions.push(jump([...path, 'deadline'], 'Set a deadline ' + policy.hours + ' hours after submission') +
      '<small>' + esc('Tracked in ' + policy.activeStates.map(id => states.get(id)).join(', ') +
        (policy.escalationHours ? '; flag for escalation after ' + policy.escalationHours + ' hours overdue' : '')) + '</small>');
  }
  if (block.assignment) {
    const field = block.referenceFields.find(field => field.id === block.assignment.field);
    restrictions.push(jump([...path, 'assignment'], 'Manage ' + field.label.toLowerCase() + ' from the queue') +
      '<small>Editable in ' + esc(block.assignment.states.map(id => states.get(id)).join(', ')) + '</small>');
  }
  if (block.exclusiveActive) {
    const field = block.referenceFields.find(field => field.id === block.exclusiveActive.field);
    restrictions.push(jump([...path, 'exclusiveActive'], 'Allow one active request per ' + field.label.toLowerCase()) +
      '<small>Active statuses include ' + esc(block.exclusiveActive.states.map(id => states.get(id)).join(', ')) + '</small>');
  }
  if (block.access) {
    restrictions.push(
      jump([...path, 'access', 'submitRoles'], 'Who can submit') + '<small>' + esc(block.access.submitRoles.join(', ')) + '</small>',
      jump([...path, 'access', 'reviewRoles'], 'Who can review') + '<small>' + esc(block.access.reviewRoles.join(', ')) +
      '. Reviewers can decide on requests from other people.</small>'
    );
  }
  return '<h3>' + jump(path, block.heading) + '</h3>' +
    eventRules.join('') + (automatic.length || restrictions.length ? list([...automatic, ...restrictions]) : '') +
    '<details><summary>Fields and statuses</summary>' + list(fields) +
    '<p>' + jump([...path, 'initial'], 'Starts in ' + states.get(block.initial)) + '</p>' + list(transitions) + '</details>';
}

function starterContract(starter) {
  if (!starter) return '';
  const notes = starter.upgradeNotes.map(note =>
    '<strong>v' + esc(note.version) + '</strong>: ' + esc(note.summary) + '<small>' + esc(note.migration) + '</small>');
  return '<section aria-labelledby="starter-contract"><h2 id="starter-contract">Starter delivery contract</h2>' +
    '<dl class="contract-list">' +
    '<div><dt>Starter version</dt><dd>v' + esc(starter.version) + '</dd></div>' +
    '<div><dt>Audience</dt><dd>' + esc(starter.audience) + '</dd></div>' +
    '<div><dt>Job</dt><dd>' + esc(starter.job) + '</dd></div>' +
    '<div><dt>Connectors</dt><dd>' + esc(starter.connectors.length ? starter.connectors.join(', ') : 'None (built-in runtime capabilities only)') + '</dd></div>' +
    '<div><dt>Fixture presets</dt><dd>' + esc(starter.fixturePresets.join(', ')) + '</dd></div>' +
    '<div><dt>Reset behavior</dt><dd>' + esc(starter.resetBehavior) + '</dd></div>' +
    '</dl>' +
    '<h3>Setup fields to customize first</h3>' + list(starter.setupFields.map(field => esc(field))) +
    '<h3>Upgrade notes</h3>' + list(notes) +
    '</section>';
}

function walkthrough(app, registry, starter) {
  const used = new Set();
  const workflows = [];
  const pages = appPages(app).map((page, index) => {
    const path = app.pages ? ['pages', index] : [];
    const blocks = [...walkBlocks(page.blocks, registry)].map(({ block, at }) => {
      const location = [...path, ...at.match(/[^.[\]]+/g).map(part => /^\d+$/.test(part) ? Number(part) : part)];
      used.add(block.type);
      if (block.type === 'workflow') workflows.push(workflowGuide(block, location));
      const type = block.type.replaceAll('-', ' ');
      return jump(location, block.heading ?? block.list?.heading ?? type) + (block.heading || block.list?.heading ? '<small>' + esc(type) + '</small>' : '');
    });
    return '<details><summary>' + esc(page.title) + '</summary><p>' + jump(app.pages ? path : ['blocks'], 'Page definition') +
      '</p>' + list(blocks) + '</details>';
  });
  const entities = (app.entities ?? []).map((entity, i) => {
    const path = ['entities', i];
    return '<details><summary>' + esc(entity.label) + '</summary><p>' + jump(path, 'Entity definition') + '</p>' +
      list(entity.fields.map((field, j) => jump([...path, 'fields', j], fieldDescription(field, field.type)))) + '</details>';
  });
  const capabilities = exportCatalog(registry).capabilities.filter(capability => used.has(capability.type));
  return starterContract(starter) +
    (workflows.length ? '<section><h2>Workflows</h2>' + workflows.join('') + '</section>' : '') +
    '<section><h2>Pages</h2>' + pages.join('') + '</section>' +
    (entities.length ? '<section><h2>Data and fields</h2>' + entities.join('') + '</section>' : '') +
    '<section><h2>Capabilities used</h2>' + list(capabilities.map(capability =>
      '<code>' + esc(capability.type) + '</code>' + (capability.summary ? '<small>' + esc(capability.summary) + '</small>' : ''))) +
    '<a href="/__sintheto/catalog">Capability catalog and schemas</a></section>';
}

const css = `
  :root{color-scheme:light;${tokenCss(lightPalette)};--gutter:clamp(1rem,4vw,3.5rem)}
  *{box-sizing:border-box}
  body{margin:0;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.55 ${uiFont}}
  a{color:var(--sin-accent-text);text-underline-offset:.2em}
  :focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
  .top{background:var(--sin-surface);border-bottom:1px solid var(--sin-border)}
  .wrap{width:min(100%,86rem);margin-inline:auto;padding-inline:var(--gutter)}
  .bar{min-height:4.5rem;display:flex;align-items:center;justify-content:space-between;gap:1rem}
  .brand{display:inline-flex;align-items:center;gap:.6rem;color:var(--sin-text);text-decoration:none;font-weight:740;letter-spacing:-.035em}
  .brand svg{width:2rem;height:2rem}
  .back{font-size:.9rem;font-weight:650}
  main{padding-block:clamp(1.7rem,4vw,3.5rem) 4rem}
  .intro{display:flex;justify-content:space-between;align-items:end;flex-wrap:wrap;gap:1rem;margin-bottom:clamp(1.2rem,3vw,2rem)}
  .eyebrow{margin:0 0 .35rem;color:var(--sin-accent-text);font-size:.85rem;font-weight:700}
  h1,h2,h3{line-height:1.12;overflow-wrap:anywhere;text-wrap:balance}
  h1{margin:0;font-size:clamp(2.2rem,5vw,3.9rem);letter-spacing:-.055em}
  h2{margin:0 0 .8rem;font-size:1.3rem;letter-spacing:-.03em}
  h3{margin:1rem 0 .45rem;font-size:1.05rem}
  .actions{display:flex;flex-wrap:wrap;gap:.5rem}
  .button{display:inline-flex;align-items:center;min-height:2.65rem;padding:.5rem .85rem;border:1px solid var(--sin-accent);border-radius:.65rem;background:var(--sin-accent);color:white;text-decoration:none;font:inherit;font-size:.9rem;font-weight:670;cursor:pointer}
  .button:hover{box-shadow:inset 0 0 0 1px currentColor}
  .button.secondary{color:var(--sin-accent-text);background:var(--sin-surface);border-color:var(--sin-input-border)}
  .button[hidden]{display:none}
  .columns{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.25fr);align-items:start;gap:clamp(.9rem,2vw,1.5rem)}
  .guide,.source{min-width:0;border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface)}
  .guide>section,.source-head{padding:clamp(1rem,2.5vw,1.45rem)}
  .guide>section+section{border-top:1px solid var(--sin-border)}
  .guide-label{margin-top:.8rem;font-size:.9rem;font-weight:650}
  .guide ul{margin:.45rem 0 .8rem;padding-inline-start:1.25rem}
  .guide li+li{margin-top:.36rem}
  .guide li ul{margin-block:.22rem .4rem}
  .guide small{display:block;color:var(--sin-muted);font-size:.86rem;overflow-wrap:anywhere}
  .contract-list{display:grid;gap:.55rem;margin:.5rem 0 .85rem}
  .contract-list dt{color:var(--sin-muted);font-size:.82rem;font-weight:650}
  .contract-list dd{margin:.1rem 0 0}
  details{margin-top:.5rem;padding:.45rem .6rem;border:1px solid var(--sin-border);border-radius:.55rem}
  summary{cursor:pointer;font-size:.94rem;font-weight:650}
  details p{margin:.45rem 0}
  .source{position:sticky;top:1rem;overflow:hidden}
  .source-head h2{margin:0}
  .source-head p{margin:.35rem 0 0;color:var(--sin-muted);font-size:.88rem}
  #copy-status:empty{display:none}
  pre{max-height:min(68vh,48rem);min-height:12rem;overflow:auto;margin:0;padding:1rem 0;background:#211b34;color:#eee7f9;font: .83rem/1.6 ui-monospace,monospace;counter-reset:line;tab-size:2}
  pre:focus-visible{outline-offset:-3px}
  .json-line{display:inline-block;min-width:100%;padding-inline:.85rem;scroll-margin-block:.65rem;counter-increment:line}
  .json-line::before{display:inline-block;width:3ch;margin-right:1.4ch;color:#b0a3c4;content:counter(line);text-align:right;user-select:none}
  .json-line:target{background:#49347d;color:white;box-shadow:inset 4px 0 #c7afff}
  .json-line:focus-visible{outline-offset:-2px;outline-color:#c7afff}
  @media(max-width:48rem){
    .columns{grid-template-columns:minmax(0,1fr)}
    .source{position:static}
    .json-line{width:100%;white-space:pre-wrap;overflow-wrap:anywhere}
    .indent{font-size:.45em}
  }
`;

export function blueprintPage(app, registry, { href, back, backLabel, open, remix, starter }) {
  return { status: 200, body: `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(app.title)} | Blueprint</title>
    <style>${css}</style></head><body>
    <header class="top"><div class="bar wrap"><a class="brand" href="${esc(back)}">${sinthetoMark}<span>Sintheto</span></a>
      <a class="back" href="${esc(back)}">${esc(backLabel)}</a></div></header>
    <main class="wrap">
      <header class="intro"><div><p class="eyebrow">Read-only blueprint</p><h1>${esc(app.title)}</h1></div>
        <div class="actions">${starter?.previewHref ? '<a class="button secondary" href="' + esc(starter.previewHref) + '">Preview starter</a>' : ''}
          ${open ? '<a class="button secondary" href="' + esc(open) + '">Open app</a>' : ''}
          ${remix ? '<a class="button secondary" href="' + esc(remix) + '">Remix with AI</a>' : ''}
          <button class="button secondary" id="copy-json" type="button" hidden>Copy JSON</button>
          <a class="button" href="${esc(href)}/download">Download JSON</a></div></header>
      <div class="columns"><div class="guide">${walkthrough(app, registry, starter)}</div>
        <section class="source" aria-labelledby="source-title"><div class="source-head">
          <h2 id="source-title">${esc(app.id)}.json</h2>
          <p>Choose a link in the walkthrough to jump to its JSON.</p><p id="copy-status" role="status"></p>
        </div><pre tabindex="0" aria-labelledby="source-title"><code id="blueprint-json">${jsonLines(app)}</code></pre></section></div>
    </main><script type="module" src="${blueprintScriptPath}"></script></body></html>` };
}
