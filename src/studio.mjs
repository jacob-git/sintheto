import { configureStudioModel, modelSettingsMarkup, modelSettingsPath } from './studio-model.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { appReview } from './app-review.mjs';
import { activeEntityRows, entityCollection } from './entities.mjs';
import { canReadApp, filterWorkflowRecords } from './access.mjs';
import { createStudioDraftStore, StaleStudioSaveError } from './studio-drafts.mjs';
import { editStructure, structurePage, structurePath, structureSection } from './studio-structure.mjs';
import { applyStudioRepair, inspectStudioImport, repairPath, studioRepairPage } from './studio-repair.mjs';
import { guidePath, guidedMaintenanceId, guidedActors, guidedPage, recognizeGuidedGoal, buildGuidedMaintenance } from './guided-authoring.mjs';
import { createPreviewTargetCheck } from './preview-target.mjs';
import { createDemoIdentity, demoActors } from './demo-identity.mjs';
import { appAction, appPages, handoffPath, pagePath, previewPath, remixStarterPath, studioPath as route, studioPreviewPath } from './application.mjs';
import { loadStarter, loadStarterBlueprint, loadStarterCards, loadStarterDelivery } from './starter-templates.mjs';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import { blueprintDownload, blueprintPage, matchBlueprintRoute } from './blueprints.mjs';
import { validate } from './definition.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';
import { createTheme, tokenCss } from './theme.mjs';
import { acceptAuthoringResponse, AuthoringMigrationError, authorBlueprint, createAuthoringRequest } from './authoring.mjs';
import { compareBlueprints, createPreviewWorkspace } from './preview.mjs';
import { setupCopyPath } from './get-started.mjs';
import { esc, render } from './render.mjs';
import { workflowComparisonLabels, workflowReferenceLabels } from './workflow-rules.mjs';
import { planWorkflowRehearsal, runWorkflowRehearsal } from './workflow-rehearsal.mjs';
import { maxBlueprintBytes, text } from './validation.mjs';

const blueprints = route + '/blueprints';
const editorScript = readFileSync(new URL('./studio-editor.mjs', import.meta.url), 'utf8');
const css = `
  :root{color-scheme:light;${tokenCss(lightPalette)};--studio-gutter:clamp(1rem,4vw,3rem)}
  *{box-sizing:border-box}
  body{margin:0;color:var(--sin-text);background:var(--sin-canvas);font:1rem/1.55 ${uiFont}}
  .bar{background:var(--sin-surface);border-bottom:1px solid var(--sin-border)}
  .bar div,main{width:min(100%,74rem);margin-inline:auto;padding-inline:var(--studio-gutter)}
  .bar div{min-height:4.5rem;display:flex;align-items:center;justify-content:space-between;gap:.75rem}
  .brand{display:inline-flex;align-items:center;gap:.6rem;font-size:1.2rem;font-weight:740;letter-spacing:-.045em;color:var(--sin-text);text-decoration:none}
  .brand svg{width:2rem;height:2rem;flex:none}
  .mode{font-size:.8rem;color:var(--sin-muted)}
  .showcase-link{font-size:.9rem;font-weight:650;text-underline-offset:.2em}
  main{padding-block:clamp(1.7rem,4.7vw,4rem) 4rem}
  .intro{padding:clamp(1.35rem,4vw,3rem);border:1px solid var(--sin-border);border-radius:1.2rem;background:radial-gradient(ellipse at 96% 0%,var(--sin-accent-surface),var(--sin-surface) 76%);margin-bottom:clamp(1.5rem,4vw,3rem)}
  h1,h2,h3{line-height:1.1;overflow-wrap:anywhere;text-wrap:balance}
  h1{margin:0;font-size:clamp(2.45rem,6vw,4.25rem);font-weight:735;letter-spacing:-.055em}h1 em{font-style:normal;color:var(--sin-accent)}
  h2{margin:0 0 .55rem;font-size:clamp(1.4rem,3vw,1.9rem);letter-spacing:-.038em}
  p{margin:.45rem 0 .9rem}.muted,.hint{color:var(--sin-muted)}.hint{font-size:.89rem}
  .intro p{max-width:50ch;margin:.7rem 0 0}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:1rem;align-items:start;margin-bottom:clamp(1.5rem,4vw,3rem)}
  .card{padding:clamp(1rem,3vw,1.55rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);min-width:0}
  .card-title{color:var(--sin-muted);font-size:.82rem;font-weight:660;margin:0 0 .35rem}
  label,summary{font-size:.9rem;font-weight:650}
  textarea,input,select{display:block;width:100%;min-width:0;min-height:2.65rem;padding:.52rem .68rem;margin:.3rem 0 .85rem;border:1px solid var(--sin-input-border);border-radius:.65rem;background:var(--sin-surface);color:var(--sin-text);font:inherit}
  textarea{min-height:5.4rem;resize:vertical}
  button,.button{display:inline-flex;align-items:center;min-height:2.65rem;padding:.5rem .85rem;border:1px solid var(--sin-accent);border-radius:.65rem;background:var(--sin-accent);color:white;font:inherit;font-size:.9rem;font-weight:670;cursor:pointer;text-decoration:none}
  button:hover,.button:hover{box-shadow:inset 0 0 0 1px currentColor}
  button[hidden]{display:none}
  .secondary{color:var(--sin-accent-text);background:var(--sin-surface);border-color:var(--sin-input-border)}
  .actions{display:flex;flex-wrap:wrap;gap:.5rem;margin:.65rem 0 1.2rem}
  a{color:var(--sin-accent-text)}:focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
  .starter-heading{margin:0 0 1rem}
  .starters + .grid{margin-top:clamp(1.5rem,4vw,3rem)}
  .starter-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18.25rem),1fr));gap:.9rem}
  .starter{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface)}
  .starter-art{display:flex;flex-direction:column;justify-content:space-between;gap:.7rem;min-height:8.8rem;padding:.9rem 1rem .8rem;background:#f1ebfc;border-bottom:1px solid var(--sin-border);color:#392668}
  .starter[data-kind="data"] .starter-art{background:#e8f5f0;color:#254d40}
  .starter[data-kind="content"] .starter-art{background:#f8eee6;color:#674532}
  .starter-art strong{font-size:1.15rem;font-weight:735;letter-spacing:-.04em;line-height:1.18;text-wrap:balance;overflow-wrap:anywhere}
  .starter-art ul{display:flex;flex-wrap:wrap;gap:.27rem;margin:0;padding:0;list-style:none}
  .starter-art li{min-width:0;padding:.22rem .42rem;border:1px solid #ffffffbf;border-radius:.35rem;background:#ffffffa3;font-size:.7rem;font-weight:650;overflow-wrap:anywhere}
  .starter-body{display:flex;flex:1;flex-direction:column;align-items:start;padding:1rem}
  .starter h4{margin:0;font-size:1.13rem;letter-spacing:-.026em}
  .starter p{margin:.42rem 0 .8rem;color:var(--sin-muted);font-size:.87rem}
  .starter p.starter-audience{margin:0 0 .85rem;font-size:.8rem}
  .starter-group + .starter-group{margin-top:1.55rem}
  .starter-group>h3{margin:0 0 .65rem;font-size:1.1rem;letter-spacing:-.02em}
  .starter-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.45rem .85rem;margin-top:auto}
  .starter-link{font-size:.88rem;font-weight:650;text-underline-offset:.2em}
  details{margin-top:1rem}summary{cursor:pointer}
  .error{padding:.8rem 1rem;border:1px solid #be8869;border-radius:.65rem;background:#fff3e9;color:#662d18}
  .save-status{margin:.65rem 0;color:var(--sin-muted);font-size:.92rem}
  .revisions{margin:.65rem 0 0;padding:0;list-style:none}
  .revision{display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap;padding:.55rem 0;border-top:1px solid var(--sin-border)}
  .revision span{overflow-wrap:anywhere}
  .reset-check{display:flex;align-items:center;gap:.6rem}
  .reset-check input{width:1.15rem;min-width:1.15rem;height:1.15rem;min-height:0;margin:0}
  .starter-setup{margin-bottom:1.4rem}
  .starter-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));gap:0 1rem}
  .starter-setup .actions{margin-bottom:.4rem}
  .starter-release{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.8rem;margin-block:1rem 1.4rem}
  .starter-release h2{font-size:1.15rem}
  .starter-release p{margin:0}
  .starter-pages{margin-bottom:.8rem}
  .starter-release details{grid-column:1/-1}
  .revision-review iframe{display:block;width:100%;height:42rem;max-height:72vh;border:1px solid var(--sin-input-border);border-radius:.8rem}
  .revision-review code{white-space:pre-wrap;overflow-wrap:anywhere}
  .revision-review .diff>li{margin:.65rem 0}
  .handoff{max-width:55rem}.handoff .card{margin-block:1rem}
  .handoff h1{font-size:clamp(2rem,6vw,3.4rem)}.handoff pre{max-height:22rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:.75rem;background:var(--sin-canvas);border-radius:.55rem}
  .handoff .test-table{overflow:auto}.handoff table{width:100%;border-collapse:collapse}
  .handoff th,.handoff td{text-align:left;padding:.5rem;border-bottom:1px solid var(--sin-border)}
  .handoff code{overflow-wrap:anywhere}.handoff textarea{resize:vertical}
  .recovery{margin-top:.75rem;padding:.75rem;border:1px solid var(--sin-input-border);border-radius:.65rem}
  .recovery dl{margin:.6rem 0}.recovery dd{margin:0 0 .6rem;white-space:pre-wrap;overflow-wrap:anywhere}
  @media(max-width:450px){.bar div{min-height:3.75rem}.mode{display:none}}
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
function demoChoices(draft) {
  if (draft?.id === 'admin-operations') return demoActors;
  if (draft?.id === guidedMaintenanceId) {
    return guidedActors.filter(actor => actor.roles.some(role => draft.access?.readRoles.includes(role)));
  }
  return [];
}
const previewActor = (draft, actor) => demoChoices(draft).some(choice => choice.id === actor?.id) ? actor : null;

function studioPage(starterCards, draft, revision, error, goal = '', actor = null, provider = false, local = null, showcase = false, recovery = [], importState, starterSource, starterWithoutFixtures, managedModel) {
  const version = '<input type="hidden" name="revision" value="' + revision + '">';
  const { content, workflow } = editableBlocks(draft);
  const editFields = (content ? '<label for="headline">Home headline</label><input id="headline" name="headline" required maxlength="200" value="' +
    esc(content.heading) + '"><label for="copy">Page text</label><textarea id="copy" name="copy" required maxlength="' +
    (content.type === 'operations-overview' ? '1000' : '4000') + '">' + esc(content.body) + '</textarea>' : '') +
    (workflow ? '<label for="field-label">Request field label</label><input id="field-label" name="fieldLabel" required maxlength="200" value="' +
      esc(workflow.fieldLabel) + '">' : '');
  const options = designs.map(([key, label]) => '<option value="' + key + '"' +
    ((draft?.presentation ?? '') === key ? ' selected' : '') + '>' + label + '</option>').join('');
  const gallery = cards => cards.map(card => `
    <form class="starter" data-kind="${card.kind}" method="post" action="${route}/template">
      ${version}<input type="hidden" name="template" value="${card.id}">
      <div class="starter-art" aria-label="Template preview">
        <strong>${esc(card.title)}</strong><ul>${card.pages.map(title => '<li>' + esc(title) + '</li>').join('')}</ul>
      </div>
      <div class="starter-body"><h4>${esc(card.name)}</h4><p>${esc(card.detail)}</p>
        <p class="starter-audience"><strong>For:</strong> ${esc(card.audience)}</p>
        <div class="starter-actions"><button class="secondary" type="submit" aria-label="Use ${esc(card.name)} template">Use template</button>
          <a class="starter-link" href="${route}/starters/${card.id}" aria-label="Preview ${esc(card.name)}">Preview</a>
          <a class="starter-link" href="${blueprints}/${card.id}" aria-label="View blueprint for ${esc(card.name)}">View blueprint</a><a class="starter-link" href="${remixStarterPath(card.id)}" aria-label="Remix ${esc(card.name)} with AI">Remix with AI</a></div>
      </div>
    </form>`).join('');
  const identities = demoChoices(draft);
  const roles = identities.length ? '<form method="post" action="' + route + '/actor">' + version +
    '<label for="actor">Demo identity</label><select id="actor" name="actor" required><option value="">Choose a role to try</option>' +
    identities.map(identity => '<option value="' + identity.id + '"' + (actor?.id === identity.id ? ' selected' : '') +
      '>' + esc(identity.label) + '</option>').join('') + '</select>' +
    '<p class="hint">These are fictional accounts for the local preview, not real sign-in credentials.</p>' +
    '<button class="secondary" type="submit">Switch demo identity</button></form>' : '';
  const canPreview = !draft?.access || canReadApp(draft, previewActor(draft, actor));
  const openPreview = canPreview ?
    '<a class="button" href="' + (showcase ? studioPreviewPath : previewPath) + '">Open preview</a>' : '';
  const starterLabel = starterSource ? '<p class="hint">Based on <a href="' + route + '/starters/' + esc(starterSource.id) +
    '">' + esc(starterSource.id) + '</a> v' + esc(starterSource.version) + ' · ' +
    (starterSource.preset === 'empty' ? 'Empty preview baseline' : starterWithoutFixtures ?
      'Original sample records are not bundled in this release' : 'Fictional sample baseline') +
    (canPreview ? ' · <a href="' + route + '/starter-comparison">Compare with bundled starter</a>' : '') + '</p>' : '';
  const resetPreview = starterSource && canPreview ? '<a class="button secondary" href="' + route +
    '/reset-starter-preview">Reset preview records</a>' : '';
  const storageNotice = local?.active ? 'You can reopen the saved draft later.' :
    local ? 'Name and save this draft to keep it.' : 'Export it first to keep a copy.';
  const history = local?.history ?? [];
  const revisions = history.length ? '<details id="revision-history"><summary>Revision history</summary>' +
    '<p class="hint">Restoring creates a new saved revision.</p><ol class="revisions">' + history.map(item =>
      '<li class="revision"><span><strong>Revision ' + item.revision + '</strong><br>' + esc(item.title) +
      '<br><time class="hint" datetime="' + esc(item.updatedAt) + '">' + esc(item.updatedAt.slice(0, 16).replace('T', ' ') + ' UTC') + '</time></span>' +
      '<a class="button secondary" href="' + route + '/revision-review/' + esc(local.active.id) + '/' + item.revision +
    '" aria-label="Review revision ' + item.revision + '">Review</a>' +
    '<form method="post" action="' + route + '/restore-revision">' + version +
      '<input type="hidden" name="restoreRevision" value="' + item.revision + '">' +
      '<button class="secondary" type="submit" aria-label="Restore revision ' + item.revision + '">Restore</button></form></li>'
    ).join('') + '</ol></details>' : '';
  const savePanel = local && draft ? '<section class="card"><h2>Keep this draft</h2>' +
    '<p id="studio-saved-label">' + (local.active ? 'Saved as <strong>' + esc(local.active.name) + '</strong> · revision ' + local.active.revision :
      'Name this draft to turn on autosave.') + '</p><div id="studio-revisions">' + revisions + '</div>' +
    '<form method="post" action="' + route + '/save-copy">' + version +
    '<label for="draft-name">Draft name</label><input id="draft-name" name="name" maxlength="100" required value="' +
    esc((local.active ? local.active.name + ' copy' : draft.title).slice(0, 100)) + '">' +
    '<button class="secondary" type="submit">' + (local.active ? 'Save a copy' : 'Save draft locally') + '</button></form></section>' : '';
  const savedList = local ? '<section class="card" id="studio-saved-list"><h2>Saved drafts</h2>' +
    (local.error ? '<p role="alert" class="error">' + esc(local.error) + '</p>' : '') +
    (local.drafts.length ? '<p class="hint">Opening a saved draft replaces the editor. Save any unsaved edits first.</p><ul>' +
      local.drafts.map(entry => '<li><form method="post" action="' + route + '/open-draft">' + version +
        '<input type="hidden" name="draftId" value="' + esc(entry.id) + '"><strong>' + esc(entry.name) +
        '</strong> · <time datetime="' + esc(entry.updatedAt) + '">' + esc(entry.updatedAt.slice(0, 10)) +
        '</time> · revision ' + entry.revision + ' <button class="secondary" type="submit" aria-label="Open saved draft ' +
        esc(entry.name) + '">Open</button></form></li>').join('') + '</ul>' : '<p>No drafts saved in this workspace yet.</p>') +
    '</section>' : '';
  const gallerySection = '<section class="starters" aria-labelledby="starter-title"><div class="starter-heading"><h2 id="starter-title">Start with a template</h2>' +
    (draft ? '<p class="hint">Choosing a template replaces the open draft. ' + storageNotice + '</p>' : '') +
    '</div><div class="starter-group"><h3>Featured walkthroughs</h3><div class="starter-grid">' +
    gallery(starterCards.filter(card => card.featured)) + '</div></div>' +
    '<div class="starter-group"><h3>More templates</h3><div class="starter-grid">' +
    gallery(starterCards.filter(card => !card.featured)) + '</div></div></section>';
  const drafts = '<div class="grid"><section class="card"><h2>Start a draft</h2><form method="post" action="' + route + '/draft">' +
    version + '<label for="goal">What do you want to build?</label><textarea id="goal" name="goal" required maxlength="2000" aria-describedby="examples">' +
    esc(goal) + '</textarea><p class="hint" id="examples">Try: Create an approval tracker called “Equipment Requests” for “Equipment needed”.</p>' +
    (draft ? '<p class="hint">A new draft replaces this one. ' + storageNotice + '</p>' : '') +
    '<div class="actions"><button type="submit">Create draft offline</button>' +
    (provider ? '<button class="secondary" type="submit" formaction="' + route + '/model-draft" aria-describedby="model-note">Create with configured model</button>' : '') +
    '</div>' + (provider ? '<p class="hint" id="model-note">The model option sends this prompt and the runtime capabilities to your configured provider. Do not include secrets or private data.</p>' : '') +
    '</form><div class="actions"><a href="' + guidePath + '">Guided creation</a><a href="' + handoffPath + '">Use your own AI chat</a>' +
    (managedModel ? '<a href="' + modelSettingsPath + '">' + (managedModel.selected() ? 'Manage model connection' : 'Connect model') + '</a>' : '') +
    '</div><details id="studio-import"' + (importState?.retry ? ' open' : '') + '><summary>Import a blueprint file</summary>' +
    '<p class="hint">Import replaces the open draft. ' + storageNotice + '</p>' +
    '<form method="post" enctype="multipart/form-data" action="' + route + '/import">' + version +
    '<label for="file">Blueprint file</label><input id="file" name="blueprint" type="file" accept=".json,application/json" required>' +
    '<button class="secondary" type="submit">Import draft</button></form></details></section>' +
    '<section class="card"><p class="card-title">Current draft</p>' +
    (draft ? '<h2' + (local?.active ? ' id="studio-draft-title"' : '') + '>' + esc(draft.title) + '</h2>' + starterLabel + '<div class="actions">' + openPreview + resetPreview +
      '<a class="button secondary" href="' + structurePath + '">Edit structure</a>' +
      '<a class="button secondary" href="' + route + '/export">Export blueprint</a></div>' + roles +
      '<form method="post" action="' + route + '/edit"' + (local?.active ?
        ' id="studio-editor" data-draft="' + esc(local.active.id) + '"' : '') + '>' + version + '<label for="title">App title</label>' +
      '<input id="title" name="title" required maxlength="200" value="' + esc(draft.title) + '">' +
      '<label for="design">App layout</label><select id="design" name="design">' + options + '</select>' +
      editFields + '<button class="secondary" type="submit">' + (local?.active ? 'Save changes' :
        local ? 'Apply edits to preview' : 'Save edits') + '</button></form>' +
      (local?.active ? '<p id="studio-save-status" class="save-status" role="status">' +
        (local.changed ? 'A newer revision is saved. Reopen this draft to continue.' :
          'All changes saved · Revision ' + local.active.revision) + '</p>' +
        '<button id="studio-reload" class="secondary" type="button" hidden>Reload and review</button>' +
        '<section class="recovery" id="studio-recovery" hidden aria-labelledby="studio-recovery-title">' +
        '<h3 id="studio-recovery-title">Unsaved edits from this tab</h3><p>Review these values before loading them into the editor.</p>' +
        '<dl id="studio-recovery-values"></dl><div class="actions">' +
        '<button id="studio-recover" class="secondary" type="button">Load recovered edits</button>' +
        '<button id="studio-discard" class="secondary" type="button">Discard recovered edits</button></div></section>' : '') :
      '<h2>No draft yet</h2><p class="muted">Choose a template, write a prompt, or import a blueprint to get started.</p>') +
    '</section></div>';
  const recoveryPanel = recovery.length ? '<section class="card" aria-label="Edits not saved"><h2>Edits not saved</h2>' +
    '<p>These are the values from your submission. Reopen the current draft and copy over only the changes you want to keep.</p>' +
    recovery.map(([label, value]) => '<label>' + esc(label) + '<textarea readonly rows="2">' + esc(value) +
      '</textarea></label>').join('') + '</section>' : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '">' + sinthetoMark + '<span>Sintheto Studio</span></a>' +
    (showcase ? '<a class="showcase-link" href="/">Back to showcase</a>' : '<span class="mode">Local workspace</span>') +
    '</div></header><main>' +
    '<header class="intro"><h1>Build the app. <em>Keep the blueprint.</em></h1>' +
    '<p class="muted">Start with a working template, or describe what you need. Try it with sample data and export the blueprint when it’s ready.</p></header>' +
    (error ? '<p id="studio-error" role="alert" class="error">' + esc(error) +
      (importState?.retry ? ' <a href="#studio-import">Choose another file</a>' : '') + '</p>' : '') +
    (importState?.pending ? '<p><a href="' + repairPath + '">Review pending import</a></p>' : '') + recoveryPanel +
    (draft ? drafts + (local ? '<div class="grid">' + savePanel + savedList + '</div>' : '') + gallerySection :
      savedList + gallerySection + drafts) + '</main>' + (local?.active ? '<script type="module" src="' + route + '/editor.js"></script>' : '') + '</body></html>';
}

function starterPage(id, starter, revision, replacing, actor, local, error, submitted) {
  const { definition, name, detail, audience, setup, notes, version, capabilities, connectors, fixtures } = starter;
  const prefix = route + '/starter-view/' + id;
  const preset = submitted?.get('preset') ?? (fixtures.length ? 'sample' : 'empty');
  const { content } = editableBlocks(definition);
  const get = (key, fallback, max) => esc((submitted?.get(key) ?? fallback).slice(0, max));
  const start = pagePath(definition.id, 'home', undefined, prefix);
  const frame = 'starter-screen';
  const screens = appPages(definition).filter(page => !page.recordSource).map(page =>
    '<a class="button secondary" target="' + frame + '" href="' +
    esc(pagePath(definition.id, page.id, undefined, prefix)) + '">' + esc(page.title) + '</a>').join('');
  return { status: 200, headers: { 'content-security-policy':
    "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" },
  body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(name) + ' | Starter preview</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '#starter-title">' + sinthetoMark + 'Studio templates</a></div></header>' +
    '<main class="revision-review"><header class="intro"><p class="card-title">STARTER · VERSION ' + esc(version) + '</p>' +
    '<h1>' + esc(name) + '</h1><p>' + esc(detail) + '</p></header>' +
    '<form id="starter-setup" method="post" class="card starter-setup" action="' + route + '/template">' +
      '<h2>Set up your copy</h2>' + (error ? '<p role="alert" class="error">' + esc(error) + '</p>' : '') +
      '<input type="hidden" name="revision" value="' + esc(revision) + '"><input type="hidden" name="template" value="' + id + '">' +
      '<input type="hidden" name="starterVersion" value="' + esc(version) + '">' +
      '<div class="starter-fields"><div><label for="starter-title-input">App title</label><input id="starter-title-input" name="title" required maxlength="200" value="' +
      get('title', definition.title, 200) + '"></div>' +
      (content ? '<div><label for="starter-headline">Home headline</label><input id="starter-headline" name="headline" required maxlength="200" value="' +
        get('headline', content.heading, 200) + '"></div>' : '') +
      '<div><label for="starter-preset">Preview records</label><select id="starter-preset" name="preset">' +
      (fixtures.length ? '<option value="sample"' + (preset === 'sample' ? ' selected' : '') + '>Fictional sample records</option>' : '') +
      '<option value="empty"' + (preset === 'empty' ? ' selected' : '') + '>Start without records</option></select></div>' +
      (local ? '<div><label for="starter-copy-name">Save as a named draft (optional)</label><input id="starter-copy-name" name="name" maxlength="100" value="' +
        get('name', '', 100) + '" placeholder="Leave blank to open without saving"></div>' : '') + '</div>' +
      '<div class="actions"><button>Use this template</button><a class="button secondary" href="' + blueprints + '/' + id + '">View blueprint</a></div>' +
      (replacing ? '<p class="hint">Using this template replaces the open draft. Save a copy or export it first to keep your edits.</p>' : '') +
    '</form><h2>Browse the screens</h2><p class="hint">Read-only preview. Forms, filters, and actions are disabled. ' +
      (fixtures.length ? 'Records are fictional.' : 'This starter has no record fixtures.') +
      (actor ? ' Viewing as ' + esc(actor.label) + '.' : '') + '</p><nav class="actions starter-pages" aria-label="Starter screens">' +
      screens + '</nav><iframe title="' + esc(name) + ' app screens" name="' + frame + '" sandbox="" src="' + esc(start) + '"></iframe>' +
    '<div class="starter-release"><section class="card"><h2>Who it is for</h2><p>' + esc(audience) + '</p></section>' +
    '<section class="card"><h2>What to customize</h2><p>' + esc(setup) + '</p></section>' +
    '<section class="card"><h2>Release notes</h2><p>' + esc(notes) + (version === '1.0.0' ? ' First catalog release.' : '') + '</p></section>' +
    '<details class="card"><summary>Capabilities and connectors</summary><p>' + capabilities.map(type => '<code>' + esc(type) + '</code>').join(', ') +
      '</p><p>' + (connectors.length ? 'Uses: ' + esc(connectors.join(', ')) : 'No external connectors required.') +
    '</p></details></div></main></body></html>' };
}

function starterReviewPage(title, content) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(title) + '</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '">' + sinthetoMark + 'Back to Studio</a></div></header>' +
    '<main class="revision-review"><h1>' + esc(title) + '</h1>' + content + '</main></body></html>';
}

function handoffPage({ version, draft, flow, message, response, registry, starter }) {
  const hidden = (name, value) => '<input type="hidden" name="' + name + '" value="' + esc(value) + '">';
  const token = flow ? hidden('token', flow.token) : '';
  const form = (path, content, upload = false) => '<form method="post" action="' + path + '"' +
    (upload ? ' enctype="multipart/form-data"' : '') + '>' + hidden('revision', version) + content + '</form>';
  const goal = flow?.request.goal ?? '';
  const starterSource = starter ?? flow?.starter;
  const exactDiff = flow?.candidate && compareBlueprints(flow.request.base ?? {}, flow.candidate);
  const exactNotes = exactDiff?.entries.length ? '<details id="proposal-diff"><summary>Exact blueprint diff</summary><ol>' +
    exactDiff.entries.map(({ kind, path, before, after }) => '<li><strong>' + esc(kind + ': ' + path) +
      '</strong><dl><dt>Before</dt><dd><code>' + esc(before ?? '(not present)') + '</code></dd><dt>After</dt><dd><code>' +
      esc(after ?? '(not present)') + '</code></dd></dl></li>').join('') + '</ol>' +
    (exactDiff.truncated ? '<p>The diff is abbreviated. Review the full JSON before publishing.</p>' : '') + '</details>' : '';
  const prepared = flow ? '<section class="card"><h2>2. Copy the request</h2><p>Paste it into an AI chat you trust. ' +
    'Sintheto sends nothing. Check the exact JSON below before sharing it; do not share secrets or private data.</p>' +
    '<p>' + (flow.request.base ? starterSource ? 'Includes the complete starter blueprint, including its rules and role names.' :
      'Includes the complete current blueprint, including its rules and role names.' :
      'Does not include the current blueprint.') + ' Every request includes your goal and the Studio capability catalog. Stored records and credentials are not attached.</p>' +
    '<div class="snippet"><button type="button" data-copy="handoff-request" hidden>Copy request</button> <span role="status"></span>' +
    '<pre tabindex="0" aria-label="Exact JSON request"><code id="handoff-request">' +
    esc(JSON.stringify(flow.request, null, 2)) + '</code></pre></div></section>' +
    '<section class="card"><h2>3. Check the response</h2><p>Paste the full JSON response, including the draft or unsupported wrapper. ' +
    'If the chat used a Markdown code block, copy only the JSON inside it.</p>' +
    form(handoffPath + '/response', token + '<label for="response">AI response JSON</label>' +
      '<textarea id="response" name="response" rows="8" required>' + esc(response ?? '') + '</textarea>' +
      '<button type="submit">Validate response</button>', true) + '</section>' : '';
  const rehearsal = flow?.rehearsal;
  const scenarios = rehearsal?.cases.length ? '<section aria-label="Test changed rules"><h3>Test changed rules</h3>' +
    '<p>These fictional submissions run against the proposal only. Expected outcomes come from each changed branch; ' +
    'actual outcomes use the full workflow. No records are kept and no real actions run.</p>' +
    (rehearsal.note ? '<p>' + esc(rehearsal.note) + '</p>' : '') +
    '<div class="test-table" tabindex="0" role="region" aria-label="Rule rehearsal results"><table><thead><tr><th scope="col">Scenario</th>' +
    '<th scope="col">Expected</th><th scope="col">Actual</th><th scope="col">Result</th></tr></thead><tbody>' +
    rehearsal.cases.map((item, index) => {
      const result = flow.results?.[index];
      return '<tr><th scope="row">' + esc(item.heading) + '<br><small>' + esc(item.fieldLabel) + ': ' +
        esc(new Intl.NumberFormat('en-US', { maximumSignificantDigits: 17 }).format(item.amount)) +
        '<br>Rule: ' + esc(item.rule) + '</small></th><td>' + esc(item.expectedLabel) + '</td><td>' +
        esc(result?.actual ?? 'Not run') + '</td><td>' + (result ? result.matched ? 'Pass' : 'Mismatch' : 'Not run') + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    (flow.results ? '<details><summary>Why each result happened</summary><p>Read the checks the workflow actually ran, ' +
      'in order, and compare with the <a href="#proposal-diff">exact blueprint diff</a>.</p>' +
      flow.results.map(({ trace }, index) => '<h4>' + esc(rehearsal.cases[index].fieldLabel) + ': ' +
        esc(rehearsal.cases[index].amount) + '</h4>' + (trace.length ? '<ol>' +
          trace.map(step => '<li><code>' + esc(step.path) + '</code>: ' + (step.kind === 'set-state' ?
            'Set state to <strong>' + esc(step.state) + '</strong>' :
            esc(step.field ?? 'State') + ' = <strong>' + esc(step.value ?? '(not set)') + '</strong>; rule ' +
            esc(workflowComparisonLabels[step.comparison] ?? workflowReferenceLabels[step.comparison] ?? 'equals') +
            (step.operand === undefined ? '' : ' <strong>' + esc(step.operand) + '</strong>') + ' — ' + (step.matched ? 'matched' : 'did not match')) + '</li>').join('') + '</ol>' :
          '<p>No rule was reached; see the submission outcome above.</p>')).join('') + '</details>' : '') +
    form(handoffPath + '/test', token + '<button type="submit" class="secondary">Run fictional tests</button>') + '</section>' :
    rehearsal ? '<p class="hint">' + esc(rehearsal.note) + '</p>' : '';
  const migration = flow?.migration;
  const migrationNote = migration ? '<section class="card" aria-label="Migration required"><h2>Why this needs a migration</h2>' +
    '<p><code>' + esc(migration.subject) + '</code>: <strong>' + esc(migration.before) + '</strong> → <strong>' +
    esc(migration.after) + '</strong>.</p><p>Existing records can still use the previous field or state. Keep the existing ' +
    'definition and add a new field if appropriate, or plan and test a separate data migration against a backup.</p>' +
    '<p>No records were inspected or changed. This proposal cannot be applied.</p></section>' : '';
  const reviewed = flow?.candidate ? '<section class="card"><h2>4. Review before applying</h2>' +
    '<p role="status">Response validated. The editor has not changed.</p>' +
    appReview(flow.request.base, flow.candidate, registry) + exactNotes + scenarios +
    (draft && (!flow.request.base || starterSource) ? '<p>This opens a new draft in the editor. Export any unsaved work first.</p>' : '') +
    form(handoffPath + '/accept', token + '<button type="submit">Apply to Studio draft</button>') + '</section>' : '';
  return { body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Use your own AI chat | Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '">' + sinthetoMark + 'Back to Studio</a></div></header><main class="handoff">' +
    '<h1>' + (starterSource ? 'Remix with AI' : 'Use your own AI chat') + '</h1><p>Take a request to a chat tool, then bring the JSON back to Studio. No connection required.</p>' +
    (message ? '<p role="alert" class="error">' + esc(message) + '</p>' : '') +
    '<section class="card"><h2>1. Prepare a request</h2>' +
    form(handoffPath, '<label for="handoff-goal">What should the AI create or change?</label>' +
      '<textarea id="handoff-goal" name="goal" required maxlength="2000">' + esc(goal) + '</textarea>' +
      (starterSource ? hidden('mode', 'starter') + hidden('starter', starterSource.id) +
        '<p>Starting with <strong>' + esc(starterSource.title) + '</strong>. The starter stays unchanged; applying the proposal opens a separate draft.</p>' :
        '<label for="handoff-mode">Blueprint context</label><select id="handoff-mode" name="mode"><option value="create">Start a new app</option>' +
        (draft ? '<option value="edit"' + (flow?.request.base ? ' selected' : '') + '>Include the current blueprint: ' +
          esc(draft.title) + '</option>' : '') + '</select>') + '<button type="submit">Prepare request</button>') + '</section>' +
    prepared + migrationNote + reviewed + '</main>' + (flow ? '<script type="module" src="' + setupCopyPath + '"></script>' : '') + '</body></html>',
    allowScript: Boolean(flow) };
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

async function invokeModel(invoke, timeoutMs, external) {
  const controller = new AbortController();
  const signal = external ? AbortSignal.any([controller.signal, external]) : controller.signal;
  let timer, aborted;
  try {
    return await Promise.race([
      Promise.resolve().then(() => { signal.throwIfAborted(); return invoke(signal); }),
      new Promise((_, reject) => {
        aborted = () => reject(new Error('Model call stopped'));
        signal.addEventListener('abort', aborted, { once: true });
        if (signal.aborted) aborted();
        timer = setTimeout(() => controller.abort(), timeoutMs);
      })
    ]);
  } catch {
    throw new Error('The configured model did not respond successfully. Try again or create a draft offline.');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', aborted);
  }
}

export function createStudioServer(options) {
  return studioRuntime(options);
}

export function mountShowcaseStudio(server, draftDirectory, target, rehearseIntegrations) {
  return studioRuntime({ draftDirectory, target, rehearseIntegrations }, server);
}

function studioRuntime({ propose, modelConnection, modelTimeoutMs = 30_000, draftDirectory, target, rehearseIntegrations } = {}, server) {
  if (propose !== undefined && typeof propose !== 'function') throw new TypeError('Studio propose must be a function');
  if (!Number.isInteger(modelTimeoutMs) || modelTimeoutMs < 1 || modelTimeoutMs > 120_000) {
    throw new RangeError('Studio model timeout must be between 1 and 120000 milliseconds');
  }
  if (propose && modelConnection !== undefined) throw new TypeError('Choose either Studio propose or modelConnection');
  const managed = configureStudioModel(modelConnection);
  const invoke = (call, signal) => invokeModel(call, modelTimeoutMs, signal);
  const model = propose && (request => invoke(signal => propose(request, { signal })));
  let modelPending = false;
  const workspace = createPreviewWorkspace({ target, rehearseIntegrations, appThemes: flagshipThemes });
  const savedDrafts = draftDirectory === undefined ? null : createStudioDraftStore(draftDirectory, workspace.registry);
  const boot = randomUUID() + ':';
  const demos = server ? createDemoIdentity({ cookieName: 'sin_showcase_demo', path: route }) : createDemoIdentity();
  let revision = 0;
  let starterFixtures = [];
  let starterSource;
  let active = null;
  let structureChange = null;
  let pendingImport = null;
  let pendingHandoff = null;
  let pendingGuide = null;
  const checkGuideTarget = createPreviewTargetCheck(target, workspace.registry);
  let gallery;
  const editorVersion = () => (savedDrafts ? boot : '') + revision;
  const structureVersion = () => boot + revision;
  const localState = () => {
    if (!savedDrafts) return null;
    try { return { active, ...savedDrafts.list(active) }; }
    catch (error) { return { active, changed: false, history: [], drafts: [], error: error.message }; }
  };
  return workspace.runtime(async (req, url) => {
    const action = url.pathname.slice(route.length);
    const importCurrent = () => {
      if (pendingImport && pendingImport.version !== structureVersion()) pendingImport = null;
      return pendingImport !== null;
    };
    const screen = async (status, error, goal, recovery) => {
      const cards = await (gallery ??= loadStarterCards());
      return { status, body: studioPage(cards, workspace.current(), editorVersion(), error, goal,
        demos.actor(req), Boolean(model), localState(), Boolean(server), recovery,
        { pending: importCurrent(), retry: action === '/import' && status >= 400 }, starterSource, starterFixtures === null, managed), autosave: Boolean(active) };
    };
    const guideScreen = (status, warning) => {
      if (pendingGuide?.version !== structureVersion()) pendingGuide = null;
      return { status, body: guidedPage({ revision: editorVersion(), state: pendingGuide,
        report: pendingGuide?.report, warning, hasDraft: Boolean(workspace.currentId()) }) };
    };
    const flowPage = (status, message, response, starter) => {
      if (pendingHandoff?.version !== structureVersion()) pendingHandoff = null;
      return { status, ...handoffPage({ version: editorVersion(), draft: workspace.current(), flow: pendingHandoff,
        message, response, registry: workspace.registry, starter,
        ...(starter ? { flow: null } : {}) }) };
    };
    const showRepair = (status, error) => importCurrent() ?
      { status, body: studioRepairPage({ ...pendingImport, error, diff: compareBlueprints(pendingImport.original, pendingImport.definition) }) } :
      screen(409, 'This pending import is no longer current. Choose the file again.');
    const section = structureSection(url.searchParams.get('section'));
    let structureForm;
    const showStructure = (status, error) => {
      const draft = workspace.current();
      if (!draft) return screen(404, 'Create or import a draft first.');
      const preview = canReadApp(draft, previewActor(draft, demos.actor(req))) ? (server ? studioPreviewPath : previewPath) : null;
      return { status, body: structurePage(draft, { section, revision: structureVersion(), preview, error,
        submitted: status === 422 ? structureForm : null,
        notice: structureChange?.description, canUndo: Boolean(structureChange?.previous) }) };
    };
    const showError = (status, error, recovery) => action === '/structure' ?
      showStructure(status, error) : screen(status, error, goal, recovery);
    const connectionPage = (status, warning, goal) => ({ status, body: starterReviewPage('Connect model',
      modelSettingsMarkup(managed, structureVersion(), warning, goal)) });
    if (url.pathname === modelSettingsPath) {
      if (!managed) return screen(404, 'No model provider is configured.');
      if (req.method === 'GET') return connectionPage(200);
      if (req.headers.origin !== url.origin) return connectionPage(403, 'Submit from the Studio page.');
      try {
        const form = await readStudioForm(req, false);
        if (form.get('connectionVersion') !== managed.version()) return connectionPage(409, 'The model connection changed. Review the current selection.');
        switch (form.get('command')) {
          case 'connect':
            if (!managed.connect(form.get('model'))) return connectionPage(422, 'Choose a model approved by your host.');
            break;
          case 'revoke':
            managed.revoke();
            break;
          case 'cancel': {
            if (!managed.take(form.get('modelReview'), structureVersion())) return connectionPage(409, 'This review is no longer current.');
            break;
          }
          case 'prepare': {
            if (form.get('draftVersion') !== structureVersion()) return connectionPage(409, 'The open draft changed. Review it first.');
            const request = createAuthoringRequest({ goal: form.get('goal'), registry: workspace.registry });
            if (!managed.prepare(request, structureVersion())) return connectionPage(409, 'Connect a model before preparing a draft.');
            break;
          }
          case 'test': {
            const status = await managed.probe(invoke);
            if (status === 409) return connectionPage(status, 'The connection changed or a test is already in progress.');
            return connectionPage(status);
          }
          default: return connectionPage(422, 'Choose a model connection action.');
        }
        return { status: 303, body: 'Model settings updated.', headers: { location: modelSettingsPath } };
      } catch (error) {
        return connectionPage(422, error.message);
      }
    }
    if (req.method === 'GET') {
      const historyRoute = /^\/(revision-review|revision-view)\/([a-f0-9-]{36})\/([1-9]\d{0,15})(?:\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?)?$/.exec(action);
      if (historyRoute) {
        const [, kind, draftId, number, appId, pageId] = historyRoute;
        let saved;
        if (active?.id === draftId) {
          try { saved = savedDrafts.inspect(active, Number(number)); }
          catch (error) {
            return screen(error instanceof StaleStudioSaveError ? 409 : 422, 'Reopen the saved draft before comparing revisions.');
          }
        }
        const identity = demos.actor(req);
        const actor = previewActor(saved?.current, identity);
        if (!saved || !canReadApp(saved.current, actor) || !canReadApp(saved.definition, actor)) {
          return screen(404, 'That saved revision is not available for review.');
        }
        const prefix = route + '/revision-view/' + draftId + '/' + number;
        if (kind === 'revision-view') {
          const selected = appId === saved.definition.id && appPages(saved.definition)
            .find(page => page.id === (pageId ?? 'home') && !page.recordSource);
          if (!selected) return screen(404, 'That revision page is not available.');
          const theme = Object.hasOwn(flagshipThemes, appId) ? createTheme(flagshipThemes[appId], workspace.registry) : undefined;
          return { status: 200, headers: {
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'"
          }, body: render(saved.definition, selected, workspace.registry, () => [], undefined, {
            actor, preview: true, appPrefix: prefix, entities: entityCollection(saved.definition), readEntity: () => []
          }, theme) };
        }
        if (appId) return screen(404, 'That saved revision is not available for review.');
        return { status: 200, headers: {
          'content-security-policy': "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
        }, body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<title>Review saved revision</title><style>' + css + '</style></head><body><header class="bar"><div>' +
          '<a class="brand" href="' + route + '#revision-history">' + sinthetoMark + 'Back to Studio</a></div></header>' +
          '<main class="revision-review"><h1>Review revision ' + saved.revision + '</h1><p>Compared with current saved revision ' +
          saved.head + '. This read-only view changes neither the editor nor saved data. Preview pages contain no live or saved records.</p>' +
          '<iframe title="Read-only preview of revision ' + saved.revision + '" sandbox="" src="' +
          esc(pagePath(saved.definition.id, 'home', undefined, prefix)) + '"></iframe>' +
          appReview(saved.definition, saved.current, workspace.registry) + '</main></body></html>' };
      }
      if (action === '') return screen(200);
      if (url.pathname === guidePath) return guideScreen(200);
      if (url.pathname === handoffPath) {
        if (!url.searchParams.has('starter')) return flowPage(200);
        const id = url.searchParams.get('starter');
        const template = await loadStarterBlueprint(id);
        return template ? flowPage(200, undefined, undefined, { id, title: template.title }) :
          flowPage(404, 'That starter is not available. Choose one from the Studio gallery.');
      }
      if (action === '/structure') return showStructure(200);
      if (action === '/repair') return showRepair(200);
      if (action === '/editor.js' && savedDrafts) return { status: 200, body: editorScript,
        headers: { 'content-type': 'text/javascript; charset=utf-8' } };
      if (action === '/export') {
        const draft = workspace.current();
        if (!draft) return screen(404, 'Create or import a draft first.');
        return blueprintDownload(draft);
      }
      if (action === '/starter-comparison' || action === '/reset-starter-preview') {
        const draft = workspace.current();
        const source = starterSource;
        const version = editorVersion();
        if (!draft || !source || !canReadApp(draft, previewActor(draft, demos.actor(req)))) {
          return screen(404, 'Open a readable starter copy first.');
        }
        if (action === '/reset-starter-preview') {
          const baseline = source.preset === 'empty' ? 'The preview will start without records.' :
            starterFixtures === null ? 'The original samples are unavailable, so the preview will start without records.' :
              'The original fictional sample records will be restored.';
          return { status: 200, body: starterReviewPage('Reset preview records',
            '<p>This removes the records and workflow history in the open preview only. The blueprint and saved draft are not changed. ' +
            baseline + '</p><form method="post" class="card starter-setup" action="' + route + '/reset-starter-preview">' +
            '<input type="hidden" name="revision" value="' + esc(version) + '">' +
            '<label class="reset-check"><input type="checkbox" name="confirm" value="yes" required> Discard the current preview records</label>' +
            '<div class="actions"><button>Reset records</button><a class="button secondary" href="' + route + '">Cancel</a></div></form>') };
        }
        const release = await loadStarterDelivery(source.id, workspace.registry);
        if (editorVersion() !== version) return screen(409, 'The open draft changed. Open its comparison again.');
        if (!release || release.definition.id !== draft.id) return screen(404, 'There is no matching bundled release for this copy.');
        validate(release.definition, workspace.registry);
        const matches = release.version === source.version;
        const exact = compareBlueprints(draft, release.definition);
        const note = matches ? 'Your copy started from the currently bundled version. Differences below are customizations, not an upgrade.' :
          'Your copy started from a different release. The comparison includes both release changes and any customizations to this copy. Read the release notes before carrying changes over.';
        return { status: 200, body: starterReviewPage('Compare with bundled starter',
          '<p><strong>' + esc(release.name) + '</strong> · Copy started at v' + esc(source.version) + ' · Bundled v' +
          esc(release.version) + '</p><p>' + esc(note) + '</p>' +
          '<section class="card"><h2>Bundled release notes</h2><p>' + esc(release.notes) + '</p>' +
          '<p>Nothing is applied here. To evaluate the bundled version, start a separate copy from its <a href="' +
          route + '/starters/' + esc(source.id) + '">starter preview</a>. Keep this copy before replacing the open draft.</p></section>' +
          '<p class="hint">Changes are shown from your open copy to the bundled starter.</p>' +
          appReview(draft, release.definition, workspace.registry) +
          '<details><summary>Exact blueprint fields · ' + exact.entries.length + (exact.truncated ? '+' : '') + '</summary>' +
          (exact.entries.length ? '<ul class="diff">' + exact.entries.map(change => '<li><strong>' + esc(change.kind) +
            ': </strong><code>' + esc(change.path) + '</code></li>').join('') + '</ul>' : '<p>No fields differ.</p>') +
          '</details>') };
      }
      const selection = /^\/starters\/([a-z0-9-]+)$/.exec(action);
      const starterFrame = /^\/starter-view\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/([a-z0-9-]+)(?:\/([^/]+))?)?$/.exec(action);
      if (selection || starterFrame) {
        const id = (selection ?? starterFrame)[1];
        const now = Date.now();
        const starter = await loadStarterDelivery(id, workspace.registry, now);
        if (!starter) return { status: 404, body: 'Starter not found.' };
        const { definition, fixtures } = starter;
        validate(definition, workspace.registry);
        const actor = demoChoices(definition).find(choice =>
          canReadApp(definition, choice) && choice.roles.includes('reviewer')) ?? null;
        if (!canReadApp(definition, actor)) return { status: 404, body: 'Starter preview not available.' };
        if (selection) return starterPage(id, starter, editorVersion(), Boolean(workspace.currentId()), actor, Boolean(savedDrafts));
        const [, , appId, pageId = 'home', routeRecord] = starterFrame;
        const selected = appId === definition.id && appPages(definition).find(page => page.id === pageId);
        if (!selected || Boolean(selected.recordSource) !== Boolean(routeRecord)) return { status: 404, body: 'Starter screen not found.' };
        const rows = (scope, collection) => fixtures.find(fixture => fixture.scope === scope && fixture.collection === collection)?.rows ?? [];
        const readRecords = collection => filterWorkflowRecords(appAction(definition, workspace.registry, collection)?.block,
          rows('workflow', collection), actor);
        let record;
        if (routeRecord) {
          let recordId;
          try { recordId = decodeURIComponent(routeRecord); }
          catch { return { status: 404, body: 'Starter sample record not found.' }; }
          record = readRecords(selected.recordSource).find(row => row.id === recordId);
          if (!record) return { status: 404, body: 'Starter sample record not found.' };
        }
        const theme = Object.hasOwn(flagshipThemes, appId) ? createTheme(flagshipThemes[appId], workspace.registry) : undefined;
        return { status: 200, headers: {
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'"
        }, body: render(definition, selected, workspace.registry, readRecords, record, {
          actor, preview: true, appPrefix: route + '/starter-view/' + id, renderedAt: now, query: url.searchParams,
          entities: entityCollection(definition), readEntity: entity => activeEntityRows(rows('entity', entity))
        }, theme) };
      }
      const match = matchBlueprintRoute(url.pathname, blueprints);
      if (match) {
        const starter = await loadStarterBlueprint(match.id);
        if (!starter) return screen(404, 'Starter blueprint not found.');
        const definition = validate(starter, workspace.registry);
        if (match.download) return blueprintDownload(definition);
        return { ...blueprintPage(definition, workspace.registry, {
          href: url.pathname, back: route + '#starter-title', backLabel: 'Studio templates', remix: remixStarterPath(match.id)
        }), allowScript: true };
      }
      return screen(404, 'Studio page not found.');
    }
    if (url.pathname === guidePath) {
      if (req.headers.origin !== url.origin) return guideScreen(403, 'Submit from the Studio page.');
      try {
        const form = await readStudioForm(req, false);
        if (form.get('revision') !== editorVersion()) return guideScreen(409, 'The editor changed. Review the current draft first.');
        const command = form.get('command');
        if (command === 'goal') {
          pendingGuide = null;
          const goal = recognizeGuidedGoal(form.get('goal'));
          pendingGuide = { goal, token: randomUUID(), version: structureVersion() };
        } else {
          const state = pendingGuide;
          if (!state || state.version !== structureVersion() || state.token !== form.get('token')) {
            return guideScreen(409, 'This plan changed. Review the latest answer before continuing.');
          }
          if (command === 'role') {
            const proposal = await buildGuidedMaintenance(form.get('role'), workspace.registry);
            if (state !== pendingGuide || state.version !== structureVersion()) return guideScreen(409, 'This plan changed. Review the latest answer.');
            pendingGuide = { ...state, proposal, token: randomUUID(), report: checkGuideTarget(proposal.definition) };
          } else if (command === 'open' && state.proposal) {
            const { definition, fixtures } = state.proposal;
            workspace.replace(definition, undefined, fixtures);
            starterFixtures = fixtures;
            starterSource = undefined;
            active = null;
            pendingGuide = null;
            pendingImport = null;
            structureChange = null;
            revision++;
            return { status: 303, body: 'Guided draft ready.', headers: { location: route } };
          } else return guideScreen(422, 'Choose who handles repair decisions before opening this draft.');
        }
        return { status: 303, body: 'Guide ready.', headers: { location: guidePath } };
      } catch (error) {
        return guideScreen(422, error.message);
      }
    }
    if ([handoffPath, handoffPath + '/response', handoffPath + '/test', handoffPath + '/accept'].includes(url.pathname)) {
      if (req.headers.origin !== url.origin) return flowPage(403, 'Submit from the Studio page.');
      const preparing = url.pathname === handoffPath;
      const checking = url.pathname.endsWith('/response');
      let raw;
      let selectedStarter;
      try {
        const form = await readStudioForm(req, checking);
        if (form.get('revision') !== editorVersion()) return flowPage(409, 'The draft changed. Prepare a new request using the current blueprint.');
        const previous = workspace.current();
        if (preparing) {
          const mode = form.get('mode');
          if (!['create', 'edit', 'starter'].includes(mode) || (mode === 'edit' && !previous)) {
            return flowPage(422, 'Choose an available blueprint context.');
          }
          const starterId = form.get('starter');
          const starter = mode === 'starter' ? await loadStarter(starterId) : null;
          if (mode === 'starter' && !starter) return flowPage(422, 'Choose a starter from the Studio gallery.');
          if (starter) selectedStarter = { id: starterId, title: starter.definition.title };
          if (form.get('revision') !== editorVersion()) return flowPage(409, 'The draft changed. Prepare a new request.');
          pendingHandoff = { request: createAuthoringRequest({ goal: form.get('goal'),
            existing: starter?.definition ?? (mode === 'edit' ? previous : undefined), registry: workspace.registry }),
            starter: starter ? { id: starterId, title: starter.definition.title, fixtures: starter.fixtures } : null,
            token: randomUUID(), version: structureVersion() };
          return { status: 303, body: 'Request ready to copy.', headers: { location: handoffPath } };
        }
        const flow = pendingHandoff;
        if (!flow || flow.version !== structureVersion() || form.get('token') !== flow.token) {
          return flowPage(409, 'This authoring request is no longer current. Prepare a new request and try again.');
        }
        if (checking) {
          delete flow.migration;
          delete flow.candidate;
          delete flow.rehearsal;
          delete flow.results;
          flow.token = randomUUID(); // Invalidate reviews from other tabs before showing new output.
          raw = form.get('response');
          if (typeof raw !== 'string' || Buffer.byteLength(raw) > maxBlueprintBytes + 4096) {
            throw new Error('Paste a JSON response no larger than 132 KiB.');
          }
          const result = acceptAuthoringResponse({ response: raw,
            existing: flow.request.base ?? undefined, registry: workspace.registry });
          if (result.kind === 'unsupported') {
            return flowPage(422, 'The AI could not prepare a draft: ' + result.reason +
              ' Clarify the goal or choose a capability in the Studio catalog.', raw);
          }
          flow.candidate = result.definition;
          flow.rehearsal = planWorkflowRehearsal(flow.request.base, flow.candidate, workspace.registry);
          return flowPage(200, undefined, raw);
        }
        if (!flow.candidate) return flowPage(409, 'Validate a response before applying it.');
        if (url.pathname.endsWith('/test')) {
          if (!flow.rehearsal.cases.length) return flowPage(422, 'There are no supported fictional tests for this proposal.');
          flow.results = runWorkflowRehearsal(flow.candidate, workspace.registry, flow.rehearsal.cases);
          return flowPage(200);
        }
        const isEdit = Boolean(flow.request.base) && !flow.starter;
        const nextHead = isEdit && active ? savedDrafts.save(flow.candidate, { active }) : null;
        if (!isEdit) {
          starterFixtures = flow.starter?.fixtures ?? [];
          starterSource = undefined;
        }
        workspace.replace(flow.candidate, flow.request.base ?? undefined, starterFixtures);
        active = nextHead;
        structureChange = null;
        pendingImport = null;
        pendingHandoff = null;
        revision++;
        return { status: 303, body: 'Draft ready.', headers: { location: route } };
      } catch (error) {
        if (error instanceof AuthoringMigrationError && pendingHandoff) pendingHandoff.migration = error;
        return flowPage(error instanceof StaleStudioSaveError ? 409 : 422, error.message,
          typeof raw === 'string' && Buffer.byteLength(raw) <= maxBlueprintBytes + 4096 ? raw : undefined, selectedStarter);
      }
    }
    let goal;
    if (req.headers.origin !== url.origin) return showError(403, 'Submit from the Studio page.');
    const storageActions = ['/save', '/save-copy', '/open-draft', '/restore-revision'];
    if (!['/draft', '/model-draft', '/edit', '/structure', '/import', '/repair', '/template', '/actor', '/reset-starter-preview',
      ...(savedDrafts ? storageActions : [])].includes(action)) return screen(404, 'Studio action not found.');
    if (action === '/model-draft' && !model && !managed) return screen(404, 'No model provider is configured.');
    const autosave = action === '/edit' && req.headers['x-sintheto-autosave'] === '1';
    let recovery = [];
    try {
      const form = await readStudioForm(req, action === '/import');
      if (action === '/repair') {
        if (!importCurrent() || pendingImport.token !== form.get('token')) return showRepair(409, 'This repair changed. Review the current import.');
        const operation = form.get('operation');
        if (operation === 'fix' && pendingImport.issue) {
          try {
            const definition = applyStudioRepair(pendingImport.definition, pendingImport.issue, form.get('value'));
            const issue = inspectStudioImport(definition, workspace.registry);
            pendingImport = { ...pendingImport, definition, issue, token: randomUUID() };
          } catch (error) {
            return showRepair(422, error.message);
          }
          return { status: 303, body: 'Repair ready for review.', headers: { location: repairPath } };
        }
        if (operation !== 'open' || pendingImport.issue) return showRepair(422, 'Resolve the validation issue before opening this blueprint.');
        const previous = workspace.current();
        const definition = pendingImport.definition;
        workspace.replace(definition, previous?.id === definition.id ? previous : undefined);
        pendingImport = null;
        starterFixtures = [];
        starterSource = undefined;
        active = null;
        structureChange = null;
        revision++;
        return { status: 303, body: 'Draft ready.', headers: { location: route } };
      }
      if (action === '/structure') structureForm = form;
      if (savedDrafts && action === '/edit' && !autosave) {
        recovery = [['App title', 'title', 200], ['Home headline', 'headline', 200], ['Page text', 'copy', 4000],
          ['Request field label', 'fieldLabel', 200], ['App layout', 'design', 50]]
          .filter(([, field]) => form.has(field)).map(([label, field, limit]) => [label, form.get(field).slice(0, limit)]);
      }
      const version = action === '/structure' ? structureVersion() : editorVersion();
      const reviewed = action === '/model-draft' && managed;
      if (!reviewed && form.get('revision') !== version) return showError(409,
        'This draft changed in another tab. Review the current draft before editing again.', recovery);
      const previous = workspace.current();
      if (action === '/reset-starter-preview') {
        if (!previous || !starterSource || !canReadApp(previous, previewActor(previous, demos.actor(req)))) {
          return screen(404, 'Open a readable starter copy first.');
        }
        if (form.get('confirm') !== 'yes') return screen(422, 'Confirm that the current preview records can be discarded.');
        workspace.resetRecords(starterFixtures);
        revision++;
        return { status: 303, body: 'Preview records reset.', headers: { location: route } };
      }
      if (action === '/actor') {
        const choices = demoChoices(previous);
        if (!choices.length) return screen(404, 'Open a draft with fictional accounts to choose a demo identity.');
        const cookie = demos.select(req, form.get('actor'), choices);
        if (!cookie) return screen(422, 'Choose a demo identity.');
        return { status: 303, body: 'Demo identity selected.', headers: { location: route, 'set-cookie': cookie } };
      }
      if (storageActions.includes(action)) {
        if (action === '/open-draft') {
          const draftId = form.get('draftId');
          const entry = savedDrafts.open(draftId);
          if (!entry) return screen(404, 'Saved draft not found.');
          let fixtures = entry.starter ? null : [];
          if (entry.starter?.preset === 'sample') {
            const release = await loadStarterDelivery(entry.starter.id, workspace.registry);
            if (release?.version === entry.starter.version) fixtures = release.fixtures;
            if (editorVersion() !== version || savedDrafts.open(draftId)?.revision !== entry.revision) {
              return screen(409, 'The draft changed. Reopen it from the latest list.');
            }
          }
          workspace.replace(entry.definition, undefined, fixtures);
          starterFixtures = fixtures;
          starterSource = entry.starter;
          const { definition, ...head } = entry;
          active = head;
        } else if (action === '/restore-revision') {
          if (!previous || !active) return screen(409, 'Open a saved draft before restoring a revision.');
          const number = form.get('restoreRevision');
          if (!/^\d{1,16}$/.test(number ?? '')) return screen(422, 'Choose a revision from the list.');
          const entry = savedDrafts.restore(active, Number(number));
          if (!entry) return screen(404, 'That revision is no longer retained.');
          workspace.replace(entry.definition, previous, starterFixtures);
          const { definition, ...head } = entry;
          active = head;
        } else {
          if (!previous) return screen(404, 'Create or import a draft first.');
          if (action === '/save' && !active) return screen(409, 'Save this as a new draft first.');
          active = savedDrafts.save(previous, action === '/save' ? { active } : { name: form.get('name'), starter: starterSource });
        }
        structureChange = null;
        revision++;
        return { status: 303, body: 'Saved draft ready.', headers: { location: route } };
      }
      if (action === '/structure') {
        if (!previous) return showStructure(404, 'Create or import a draft first.');
        const undo = form.get('command') === 'undo';
        if (undo && !structureChange?.previous) return showStructure(409, 'There is no structural change to undo.');
        const candidate = undo ? structureChange.previous : structuredClone(previous);
        const description = undo ? 'Last structural change undone.' : editStructure(candidate, form);
        if (!isDeepStrictEqual(candidate, previous)) {
          const nextHead = active ? savedDrafts.save(candidate, { active }) : null;
          workspace.replace(candidate, previous, starterFixtures);
          active = nextHead;
          structureChange = { description, previous: undo ? null : previous };
          revision++;
        }
        return { status: 303, body: 'Draft ready.', headers: { location: structurePath + '?section=' + section } };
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
          let item;
          try {
            if (reviewed) {
              if (form.get('confirm') !== 'yes') return connectionPage(422, 'Confirm the exact request before sending it.');
              item = managed.take(form.get('modelReview'), structureVersion());
              if (!item) return connectionPage(409, 'This request is no longer current. Review a fresh request before sending.');
              const response = await invoke(signal => managed.propose(item, signal), item.lease.controller.signal);
              if (!managed.current(item.lease)) return connectionPage(409, 'The model connection changed; no draft was applied.');
              result = acceptAuthoringResponse({ response, registry: workspace.registry });
            } else {
              result = await authorBlueprint({ goal, registry: workspace.registry, propose: model });
            }
          } catch (error) {
            if (reviewed) return item && !managed.current(item.lease) ?
              connectionPage(409, 'The model connection changed; no draft was applied.') : connectionPage(422, error.message);
            throw error;
          } finally { modelPending = false; }
        } else {
          result = await authorBlueprint({ goal: goal?.replace(/[“”]/g, '"'), registry: workspace.registry });
        }
        if (result.kind === 'unsupported') return reviewed ? connectionPage(422, result.reason) : screen(422, result.reason, form.get('goal'));
        candidate = result.definition;
      } else if (action === '/edit') {
        if (!previous) return screen(404, 'Create or import a draft first.');
        candidate = editDraft(structuredClone(previous), form);
        fixtures = starterFixtures;
      } else if (action === '/template') {
        const starterId = form.get('template');
        const starter = await loadStarterDelivery(starterId, workspace.registry);
        if (!starter) return screen(422, 'Choose a template from the gallery.');
        const { definition, version: releaseVersion } = starter;
        const configured = form.has('starterVersion');
        const preset = configured ? form.get('preset') : (starter.fixtures.length ? 'sample' : 'empty');
        const name = form.get('name')?.trim();
        const actor = demoChoices(definition).find(choice =>
          canReadApp(definition, choice) && choice.roles.includes('reviewer')) ?? null;
        const invalid = (status, error) => ({ ...starterPage(starterId, starter, editorVersion(), Boolean(previous),
          actor, Boolean(savedDrafts), error, form), status });
        if (editorVersion() !== version) return screen(409, 'This draft changed in another tab. Review the current draft before editing again.');
        if (configured && form.get('starterVersion') !== releaseVersion) return invalid(409, 'The starter changed. Review this release before creating a copy.');
        if (!['sample', 'empty'].includes(preset) || (preset === 'sample' && !starter.fixtures.length)) {
          return invalid(422, 'Choose an available record preset.');
        }
        if (name && !savedDrafts) return invalid(422, 'Named copies require Studio with a local draft directory.');
        const source = { id: starterId, version: releaseVersion, preset };
        try {
          candidate = configured ? editDraft(structuredClone(definition), new URLSearchParams(
            [...form].filter(([key]) => key === 'title' || key === 'headline'))) : definition;
          validate(candidate, workspace.registry);
          const head = name ? savedDrafts.save(candidate, { name, starter: source }) : null;
          fixtures = preset === 'empty' ? null : starter.fixtures;
          workspace.replace(candidate, undefined, fixtures);
          starterFixtures = fixtures;
          starterSource = source;
          active = head;
          structureChange = null;
          pendingImport = null;
          revision++;
          return { status: 303, body: 'Starter copy ready.', headers: { location: route } };
        } catch (error) { return invalid(422, error.message); }
      } else {
        const upload = form.get('blueprint');
        if (!(upload instanceof File) || upload.size > maxBlueprintBytes) throw new Error('Choose a blueprint JSON file up to 128 KiB.');
        try { candidate = JSON.parse(await upload.text()); }
        catch (error) {
          const where = /\(line (\d+) column (\d+)\)/.exec(error.message);
          throw new Error('The uploaded file is not valid JSON.' + (where ? ' Check line ' + where[1] + ', column ' + where[2] + '.' : ''));
        }
      }
      if (editorVersion() !== version) return screen(409, 'This draft changed in another tab. Review the current draft before editing again.');
      if (action === '/import') {
        const issue = inspectStudioImport(candidate, workspace.registry);
        if (issue) {
          pendingImport = { definition: candidate, original: candidate, issue, version: structureVersion(), token: randomUUID() };
          return showRepair(422);
        }
        pendingImport = null;
      }
      const nextHead = action === '/edit' && active ? savedDrafts.save(candidate, { active }) : null;
      const ready = { status: 303, body: 'Draft ready.', headers: { location: route } };
      if (nextHead && nextHead.revision === active.revision) {
        return autosave ? screen(200) : ready;
      }
      workspace.replace(candidate, previous && candidate?.id === previous.id ? previous : undefined, fixtures);
      starterFixtures = fixtures;
      if (action !== '/edit') starterSource = undefined;
      active = nextHead;
      structureChange = null;
      revision++;
      return autosave ? screen(200) : ready;
    } catch (error) {
      return showError(error instanceof StaleStudioSaveError ? 409 : 422, action === '/structure' ? error : error.message, recovery);
    }
  }, request => {
    const actor = demos.actor(request);
    return actor ? previewActor(workspace.current(), actor) : null;
  }, server);
}
