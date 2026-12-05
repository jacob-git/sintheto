import { createDemoIdentity, demoActors } from './demo-identity.mjs';
import { appPages } from './application.mjs';
import { loadStarter, starterCards } from './starter-templates.mjs';
import { authorBlueprint } from './authoring.mjs';
import { createPreviewWorkspace } from './preview.mjs';
import { esc } from './render.mjs';
import { text } from './validation.mjs';

const route = '/__sintheto/studio';
const css = `
  *{box-sizing:border-box}
  :root{font:100%/1.55 system-ui,sans-serif;color:#142b25;background:#eef3ef}
  body{margin:0}
  .bar{background:#102820;color:#eef8ee;padding:1rem max(1.25rem,calc((100vw - 70rem)/2))}
  .bar div{display:flex;align-items:center;justify-content:space-between;gap:1rem;white-space:nowrap}
  .brand{font-weight:800;letter-spacing:-.04em;font-size:1.35rem}.mode{font-size:.83rem;color:#c4d9cd}
  main{max-width:72.5rem;margin:auto;padding:2.5rem 1.25rem 4rem}.intro{max-width:45rem;margin-bottom:2rem}
  .eyebrow{font-weight:750;color:#135e4c;text-transform:uppercase;letter-spacing:.14em;font-size:.76rem}
  h1{font-size:clamp(2rem,6vw,4rem);line-height:1;letter-spacing:-.065em;margin:.5rem 0 .9rem}
  h2{letter-spacing:-.03em;margin:.2rem 0 .65rem;line-height:1.15}
  p{margin:.4rem 0 1rem}.muted,.hint{color:#405d51}.hint{font-size:.92rem}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,23rem),1fr));gap:1rem;align-items:start}
  .card{background:#fff;border:1px solid #c4d6cc;border-radius:16px;padding:1.35rem;min-width:0}
  .draft{border-top:5px solid #16806a;overflow-wrap:anywhere}
  label,summary{font-weight:650}textarea,input{display:block;width:100%;padding:.6rem .75rem;margin:.35rem 0 .85rem;border:1px solid #6d847d;border-radius:7px;background:#f9fbfa;color:inherit;font:inherit}
  textarea{min-height:6rem;resize:vertical}
  button,.button{display:inline-block;padding:.55rem .9rem;border-radius:7px;border:1px solid #145f51;background:#145f51;color:white;font:inherit;font-weight:650;cursor:pointer;text-decoration:none}
  .secondary{color:#145f51;background:white}.actions{display:flex;flex-wrap:wrap;gap:.5rem;margin:.9rem 0 1.25rem}
  a{color:#145f51}:focus-visible{outline:3px solid #186a52;outline-offset:3px}
  .starters{margin:0 0 1.3rem}.starter-heading{margin:0 0 .85rem}.starter-heading h2{margin-bottom:.35rem}
  .starter-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.75rem}
  .starter{display:flex;flex-direction:column;border:1px solid #c4d6cc;border-radius:14px;background:#fff;padding:1rem;min-width:0;height:100%}
  .starter[data-kind="workflow"]{border-top:4px solid #37796c}.starter[data-kind="data"]{border-top:4px solid #345989}.starter[data-kind="content"]{border-top:4px solid #795c9e}
  .starter .eyebrow{font-size:.65rem;margin:0 0 .45rem}.starter h3{margin:0;letter-spacing:-.025em;font-size:1.07rem}
  .starter p:not(.eyebrow){font-size:.85rem;color:#405d51;margin:.35rem 0 .75rem}
  .starter button{align-self:flex-start;margin-top:auto}
  select{display:block;width:100%;padding:.6rem .75rem;margin:.35rem 0 .85rem;border:1px solid #6d847d;border-radius:7px;background:#f9fbfa;color:inherit;font:inherit}
  details{margin-top:1.1rem}summary{cursor:pointer}.error{background:#fff4e9;color:#5c260f;border:1px solid #ad6040;border-radius:8px;padding:.75rem;margin-bottom:1rem}
`;
const designs = [['', 'Standard'], ['workspace', 'Operations workspace'], ['editorial', 'Editorial site']];
function editableBlocks(app) {
  const pages = app ? appPages(app) : [];
  const home = pages.find(page => page.id === 'home');
  return {
    content: home?.blocks.find(block => ['text', 'content-page', 'operations-overview'].includes(block.type)),
    workflow: pages.flatMap(page => page.blocks).find(block => block.type === 'workflow')
  };
}
function studioPage(draft, revision, error, goal = '', actor = null, provider = false) {
  const version = '<input type="hidden" name="revision" value="' + revision + '">';
  const { content, workflow } = editableBlocks(draft);
  const editFields = (content ? '<label for="headline">Home headline</label><input id="headline" name="headline" required maxlength="200" value="' +
    esc(content.heading) + '"><label for="copy">Page text</label><textarea id="copy" name="copy" required maxlength="' +
    (content.type === 'operations-overview' ? '1000' : '4000') + '">' + esc(content.body) + '</textarea>' : '') +
    (workflow ? '<label for="field-label">Request field label</label><input id="field-label" name="fieldLabel" required maxlength="200" value="' +
      esc(workflow.fieldLabel) + '">' : '');
  const options = designs.map(([key, label]) => '<option value="' + key + '"' +
    ((draft?.presentation ?? '') === key ? ' selected' : '') + '>' + label + '</option>').join('');
  const gallery = starterCards.map(card => '<form class="starter" data-kind="' + card.kind + '" method="post" action="' + route + '/template">' +
    version + '<input type="hidden" name="template" value="' + card.id + '"><p class="eyebrow">' + esc(card.tag) +
    '</p><h3>' + esc(card.name) + '</h3><p>' + esc(card.detail) + '</p><button class="secondary" type="submit" aria-label="Use ' +
    esc(card.name) + ' template">Use template</button></form>').join('');
  const roles = draft?.id === 'admin-operations' ? '<form method="post" action="' + route + '/actor">' + version +
    '<label for="actor">Demo identity</label><select id="actor" name="actor" required><option value="">Choose a role to try</option>' +
    demoActors.map(identity => '<option value="' + identity.id + '"' + (actor?.id === identity.id ? ' selected' : '') +
      '>' + esc(identity.label) + '</option>').join('') + '</select>' +
    '<p class="hint">These are fictional accounts for the local preview, not real sign-in credentials.</p>' +
    '<button class="secondary" type="submit">Switch demo identity</button></form>' : '';
  const canPreview = !draft?.access || (draft.id === 'admin-operations' && actor);
  const openPreview = canPreview ? '<a class="button" href="/__sintheto/preview">Open preview</a>' : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<span class="brand">Sintheto Studio</span><span class="mode">Local workspace</span></div></header><main>' +
    '<header class="intro"><p class="eyebrow">Intent → Blueprint → Preview</p><h1>Build the app.<br>Keep the blueprint.</h1>' +
    '<p class="muted">Describe a page or approval workflow, try it with sample data, and take the definition with you. Nothing is published.</p></header>' +
    (error ? '<p role="alert" class="error">' + esc(error) + '</p>' : '') +
    '<section class="starters" aria-labelledby="starter-title"><div class="starter-heading"><h2 id="starter-title">Start with a template</h2>' +
    '<p class="hint">' + (draft ? 'Starting from a template replaces this draft. Export it first to keep a copy.' :
      'Start with real pages, a working flow, and sample records where useful.') + '</p></div><div class="starter-grid">' + gallery +
    '</div></section><div class="grid"><section class="card"><h2>Start a draft</h2><form method="post" action="' + route + '/draft">' +
    version + '<label for="goal">What do you want to build?</label><textarea id="goal" name="goal" required maxlength="2000" aria-describedby="examples">' +
    esc(goal) + '</textarea><p class="hint" id="examples">Try: Create an approval tracker called “Equipment Requests” for “Equipment needed”.</p>' +
    (draft ? '<p class="hint">A new draft replaces this one. Export first to keep a copy.</p>' : '') +
    '<div class="actions"><button type="submit">Create draft offline</button>' +
    (provider ? '<button class="secondary" type="submit" formaction="' + route + '/model-draft" aria-describedby="model-note">Create with configured model</button>' : '') +
    '</div>' + (provider ? '<p class="hint" id="model-note">The model option sends this prompt and the runtime capabilities to your configured provider. Do not include secrets or private data.</p>' : '') +
    '</form><details><summary>Import a blueprint file</summary>' +
    '<p class="hint">Import replaces the current in-memory draft. Export it first if you want to keep it.</p>' +
    '<form method="post" enctype="multipart/form-data" action="' + route + '/import">' + version +
    '<label for="file">Blueprint file</label><input id="file" name="blueprint" type="file" accept=".json,application/json" required>' +
    '<button class="secondary" type="submit">Import draft</button></form></details></section>' +
    '<section class="card draft"><p class="eyebrow">Current draft</p>' +
    (draft ? '<h2>' + esc(draft.title) + '</h2><div class="actions">' +
      openPreview +
      '<a class="button secondary" href="' + route + '/export">Export blueprint</a></div>' + roles +
      '<form method="post" action="' + route + '/edit">' + version + '<label for="title">App title</label>' +
      '<input id="title" name="title" required maxlength="200" value="' + esc(draft.title) + '">' +
      '<label for="design">App layout</label><select id="design" name="design">' + options + '</select>' +
      editFields + '<button class="secondary" type="submit">Save edits</button></form>' :
      '<h2>No draft yet</h2><p class="muted">Create or import a draft to edit it, preview it, or export it.</p>') +
    '</section></div></main></body></html>';
}

async function readStudioForm(req, upload) {
  const limit = upload ? 136 * 1024 : 36 * 1024;
  const contentType = req.headers['content-type'] ?? '';
  const expected = upload ? /^multipart\/form-data\s*;/i : /^application\/x-www-form-urlencoded(?:\s*;|$)/i;
  if (!expected.test(contentType)) throw new Error('Use the Studio form to submit this request.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new Error('The submission exceeds the Studio size limit.');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  return upload ? new Response(body, { headers: { 'content-type': contentType } }).formData()
    : new URLSearchParams(body.toString('utf8'));
}

function editDraft(draft, form) {
  const title = form.get('title')?.trim();
  text(title, 'App title');
  if (draft.pages) {
    const home = draft.pages.find(page => page.id === 'home');
    if (home.title === draft.title) home.title = title;
  }
  draft.title = title;
  const { content, workflow } = editableBlocks(draft);
  if (form.has('design')) {
    const choice = form.get('design');
    if (!designs.some(([key]) => key === choice)) throw new Error('Choose a supported app layout.');
    if (choice) draft.presentation = choice;
    else delete draft.presentation;
  }
  if (content && form.has('headline')) {
    const value = form.get('headline')?.trim();
    text(value, 'Home headline');
    content.heading = value;
  }
  if (content && form.has('copy')) {
    const value = form.get('copy')?.trim();
    text(value, 'Page text', content.type === 'operations-overview' ? 1000 : 4000);
    content.body = value;
  }
  if (workflow && form.has('fieldLabel')) {
    const value = form.get('fieldLabel')?.trim();
    text(value, 'Request field label');
    workflow.fieldLabel = value;
  }
  return draft;
}

function modelAdapter(provider, timeoutMs) {
  return async request => {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => provider(request, { signal: controller.signal })),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Model timeout'));
            controller.abort();
          }, timeoutMs);
        })
      ]);
    } catch {
      throw new Error('The configured model did not respond successfully. Try again or create a draft offline.');
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createStudioServer({ propose, modelTimeoutMs = 30_000 } = {}) {
  if (propose !== undefined && typeof propose !== 'function') throw new TypeError('Studio propose must be a function');
  if (!Number.isInteger(modelTimeoutMs) || modelTimeoutMs < 1 || modelTimeoutMs > 120_000) {
    throw new RangeError('Studio model timeout must be between 1 and 120000 milliseconds');
  }
  const model = propose && modelAdapter(propose, modelTimeoutMs);
  let modelPending = false;
  const workspace = createPreviewWorkspace();
  const demos = createDemoIdentity();
  let revision = 0;
  let starterFixtures = [];
  return workspace.runtime(async (req, url) => {
    const screen = (status, error, goal) => ({ status, body: studioPage(workspace.current(), revision, error, goal, demos.actor(req), Boolean(model)) });
    const action = url.pathname.slice(route.length);
    if (req.method === 'GET') {
      if (action === '') return screen(200);
      if (action === '/export') {
        const draft = workspace.current();
        if (!draft) return screen(404, 'Create or import a draft first.');
        return { status: 200, body: JSON.stringify(draft, null, 2) + '\n', headers: {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': 'attachment; filename="' + draft.id + '.json"'
        } };
      }
      return screen(404, 'Studio page not found.');
    }
    if (req.headers.origin !== url.origin) return screen(403, 'Submit from the Studio page.');
    if (!['/draft', '/model-draft', '/edit', '/import', '/template', '/actor'].includes(action)) return screen(404, 'Studio action not found.');
    if (action === '/model-draft' && !model) return screen(404, 'No model provider is configured.');
    let goal;
    try {
      const form = await readStudioForm(req, action === '/import');
      const version = String(revision);
      if (form.get('revision') !== version) return screen(409, 'This draft changed in another tab. Review the current draft before editing again.');
      const previous = workspace.current();
      if (action === '/actor') {
        if (previous?.id !== 'admin-operations') return screen(404, 'Open the Admin Operations starter to choose a fictional account.');
        const cookie = demos.select(req, form.get('actor'));
        if (!cookie) return screen(422, 'Choose a demo identity.');
        return { status: 303, body: 'Demo identity selected.', headers: { location: route, 'set-cookie': cookie } };
      }
      let candidate;
      let fixtures = [];
      if (action === '/draft' || action === '/model-draft') {
        const useModel = action === '/model-draft';
        goal = form.get('goal');
        if (useModel && modelPending) return screen(409, 'A model draft is already being generated.', goal);
        let result;
        if (useModel) {
          modelPending = true;
          try {
            result = await authorBlueprint({ goal, registry: workspace.registry, propose: model });
          } finally { modelPending = false; }
        } else {
          result = await authorBlueprint({ goal: goal?.replace(/[“”]/g, '"'), registry: workspace.registry });
        }
        if (result.kind === 'unsupported') return screen(422, result.reason, form.get('goal'));
        candidate = result.definition;
      } else if (action === '/edit') {
        if (!previous) return screen(404, 'Create or import a draft first.');
        candidate = editDraft(structuredClone(previous), form);
        fixtures = starterFixtures;
      } else if (action === '/template') {
        const starter = await loadStarter(form.get('template'));
        if (!starter) return screen(422, 'Choose a template from the gallery.');
        ({ definition: candidate, fixtures } = starter);
      } else {
        const upload = form.get('blueprint');
        if (!(upload instanceof File) || upload.size > 128 * 1024) throw new Error('Choose a blueprint JSON file up to 128 KiB.');
        try { candidate = JSON.parse(await upload.text()); }
        catch { throw new Error('The uploaded file is not valid JSON.'); }
      }
      if (String(revision) !== version) return screen(409, 'This draft changed in another tab. Review the current draft before editing again.');
      workspace.replace(candidate, previous && candidate?.id === previous.id ? previous : undefined, fixtures);
      starterFixtures = fixtures;
      revision++;
      return { status: 303, body: 'Draft ready.', headers: { location: route } };
    } catch (error) { return screen(422, error.message, goal); }
  }, request => workspace.currentId() === 'admin-operations' ? demos.actor(request) : null);
}
