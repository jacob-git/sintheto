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
  details{margin-top:1.1rem}summary{cursor:pointer}.error{background:#fff4e9;color:#5c260f;border:1px solid #ad6040;border-radius:8px;padding:.75rem;margin-bottom:1rem}
`;
function studioPage(draft, revision, error, goal = '') {
  const version = '<input type="hidden" name="revision" value="' + revision + '">';
  const textBlock = draft?.blocks?.find(block => block.type === 'text');
  const workflow = draft?.blocks?.find(block => block.type === 'workflow');
  const editFields = (textBlock ? '<label for="copy">Page text</label><textarea id="copy" name="copy" required maxlength="4000">' +
    esc(textBlock.body) + '</textarea>' : '') + (workflow ? '<label for="field-label">Request field label</label>' +
    '<input id="field-label" name="fieldLabel" required maxlength="200" value="' + esc(workflow.fieldLabel) + '">' : '');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<span class="brand">Sintheto Studio</span><span class="mode">Local workspace</span></div></header><main>' +
    '<header class="intro"><p class="eyebrow">Intent → Blueprint → Preview</p><h1>Build the app.<br>Keep the blueprint.</h1>' +
    '<p class="muted">Describe a page or approval workflow, try it with sample data, and take the definition with you. Nothing is published.</p></header>' +
    (error ? '<p role="alert" class="error">' + esc(error) + '</p>' : '') +
    '<div class="grid"><section class="card"><h2>Start a draft</h2><form method="post" action="' + route + '/draft">' +
    version + '<label for="goal">What do you want to build?</label><textarea id="goal" name="goal" required maxlength="2000" aria-describedby="examples">' +
    esc(goal) + '</textarea><p class="hint" id="examples">Try: Create an approval tracker called “Equipment Requests” for “Equipment needed”.</p>' +
    (draft ? '<p class="hint">A new draft replaces this one. Export first to keep a copy.</p>' : '') +
    '<button type="submit">Create draft</button></form><details><summary>Import a blueprint file</summary>' +
    '<p class="hint">Import replaces the current in-memory draft. Export it first if you want to keep it.</p>' +
    '<form method="post" enctype="multipart/form-data" action="' + route + '/import">' + version +
    '<label for="file">Blueprint file</label><input id="file" name="blueprint" type="file" accept=".json,application/json" required>' +
    '<button class="secondary" type="submit">Import draft</button></form></details></section>' +
    '<section class="card draft"><p class="eyebrow">Current draft</p>' +
    (draft ? '<h2>' + esc(draft.title) + '</h2><div class="actions">' +
      '<a class="button" href="/__sintheto/preview">Open preview</a>' +
      '<a class="button secondary" href="' + route + '/export">Export blueprint</a></div>' +
      '<form method="post" action="' + route + '/edit">' + version + '<label for="title">App title</label>' +
      '<input id="title" name="title" required maxlength="200" value="' + esc(draft.title) + '">' +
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
  const content = draft.blocks?.find(block => block.type === 'text');
  const workflow = draft.blocks?.find(block => block.type === 'workflow');
  if (content && form.has('copy')) {
    const value = form.get('copy')?.trim();
    text(value, 'Page text', 4000);
    content.body = value;
  }
  if (workflow && form.has('fieldLabel')) {
    const value = form.get('fieldLabel')?.trim();
    text(value, 'Request field label');
    workflow.fieldLabel = value;
  }
  return draft;
}

export function createStudioServer() {
  const workspace = createPreviewWorkspace();
  let revision = 0;
  return workspace.runtime(async (req, url) => {
    const screen = (status, error, goal) => ({ status, body: studioPage(workspace.current(), revision, error, goal) });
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
    if (!['/draft', '/edit', '/import'].includes(action)) return screen(404, 'Studio action not found.');
    let goal;
    try {
      const form = await readStudioForm(req, action === '/import');
      const version = String(revision);
      if (form.get('revision') !== version) return screen(409, 'This draft changed in another tab. Review the current draft before editing again.');
      const previous = workspace.current();
      let candidate;
      if (action === '/draft') {
        goal = form.get('goal')?.replace(/[“”]/g, '"');
        const result = await authorBlueprint({ goal, registry: workspace.registry });
        if (result.kind === 'unsupported') return screen(422, result.reason, form.get('goal'));
        candidate = result.definition;
      } else if (action === '/edit') {
        if (!previous) return screen(404, 'Create or import a draft first.');
        candidate = editDraft(structuredClone(previous), form);
      } else {
        const upload = form.get('blueprint');
        if (!(upload instanceof File) || upload.size > 128 * 1024) throw new Error('Choose a blueprint JSON file up to 128 KiB.');
        try { candidate = JSON.parse(await upload.text()); }
        catch { throw new Error('The uploaded file is not valid JSON.'); }
      }
      if (String(revision) !== version) return screen(409, 'This draft changed in another tab. Review the current draft before editing again.');
      workspace.replace(candidate, previous && candidate?.id === previous.id ? previous : undefined);
      revision++;
      return { status: 303, body: 'Draft ready.', headers: { location: route } };
    } catch (error) { return screen(422, error.message, goal); }
  });
}
