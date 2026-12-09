import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { appReview } from './app-review.mjs';
import { entityCollection } from './entities.mjs';
import { previewConnectorMapping, renderMappingStudioPage, validateConnectorMapping } from './connector-mapping.mjs';
import { mockCatalogPack } from './packs/mock-catalog.mjs';
import { canReadApp } from './access.mjs';
import { createStudioDraftStore, StaleStudioSaveError } from './studio-drafts.mjs';
import { editStructure, structurePage, structurePath, structureSection } from './studio-structure.mjs';
import { applyStudioRepair, inspectStudioImport, repairPath, studioRepairPage } from './studio-repair.mjs';
import { guidePath, guidedMaintenanceId, guidedActors, guidedPage, recognizeGuidedGoal, buildGuidedMaintenance } from './guided-authoring.mjs';
import { createPreviewTargetCheck } from './preview-target.mjs';
import { createDemoIdentity, demoActors } from './demo-identity.mjs';
import { appPages, builderPath, builderSavePath, builderValidatePath, handoffPath, pagePath, previewPath, remixStarterPath, studioPath as route, studioPreviewPath, docsPath } from './application.mjs';
import { fingerprint } from './fingerprint.mjs';
import { builderScript, builderScriptPath, renderBuilderPage } from './studio-builder.mjs';
import { blankStarterFixtures, loadStarter, loadStarterBlueprint, loadStarterCards, loadStarterCatalog, loadStarterManifest } from './starter-templates.mjs';
import flagshipThemes from '../examples/flagship-themes.json' with { type: 'json' };
import { blueprintDownload, blueprintPage, matchBlueprintRoute } from './blueprints.mjs';
import { validate } from './definition.mjs';
import { appMonogram, lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';
import { createTheme, tokenCss } from './theme.mjs';
import { acceptAuthoringResponse, AuthoringMigrationError, authorBlueprint, createAuthoringRequest } from './authoring.mjs';
import { compareBlueprints, createPreviewWorkspace } from './preview.mjs';
import { setupCopyPath } from './get-started.mjs';
import { esc, render } from './render.mjs';
import { createStudioModelManager, modelProviders } from './studio-model.mjs';
import { workflowComparisonLabels, workflowReferenceLabels } from './workflow-rules.mjs';
import { planWorkflowRehearsal, runWorkflowRehearsal } from './workflow-rehearsal.mjs';
import { maxBlueprintBytes, text } from './validation.mjs';

const blueprints = route + '/blueprints';
const modelPath = route + '/model';
const mappingPath = route + '/mapping';
const editorScript = readFileSync(new URL('./studio-editor.mjs', import.meta.url), 'utf8');
const css = `
  :root{color-scheme:light dark;${tokenCss(lightPalette)};--studio-gutter:clamp(1rem,4vw,3rem)}
  *{box-sizing:border-box}
  body{margin:0;color:var(--sin-text);background:var(--sin-canvas);font:1rem/1.55 ${uiFont}}
  .bar{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.86);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--sin-border)}
  .bar div,main{width:min(100%,74rem);margin-inline:auto;padding-inline:var(--studio-gutter)}
  .bar div{min-height:4.2rem;display:flex;align-items:center;justify-content:space-between;gap:.75rem}
  .brand{display:inline-flex;align-items:center;gap:.6rem;font-size:1.2rem;font-weight:740;letter-spacing:-.045em;color:var(--sin-text);text-decoration:none}
  .brand svg{width:2rem;height:2rem;flex:none}
  .mode{font-size:.8rem;color:var(--sin-muted)}
  .showcase-link{font-size:.9rem;font-weight:650;text-underline-offset:.2em}
  .bar-nav{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
  main{padding-block:clamp(1.7rem,4.7vw,4rem) 4rem}
  .intro{padding:clamp(1.35rem,4vw,3rem);border:1px solid var(--sin-border);border-radius:1.2rem;background:radial-gradient(ellipse at 96% 0%,var(--sin-accent-surface),var(--sin-surface) 76%);margin-bottom:clamp(1.5rem,4vw,3rem)}
  h1,h2,h3{line-height:1.1;overflow-wrap:anywhere;text-wrap:balance}
  h1{margin:0;font-size:clamp(2.45rem,6vw,4.25rem);font-weight:735;letter-spacing:-.055em}h1 em{font-style:normal;color:var(--sin-accent)}h1 .hint{font-size:.45em;font-weight:580;letter-spacing:0;margin-left:.25rem}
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
  .starter-group{margin:1.25rem 0 .75rem;font-size:1.12rem;letter-spacing:-.02em}
  .starters + .grid{margin-top:clamp(1.5rem,4vw,3rem)}
  .starter-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
  .starter{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);box-shadow:0 1px 3px rgba(15,23,42,.04);transition:transform .15s ease,box-shadow .15s ease}
  .starter:hover{transform:translateY(-2px);box-shadow:0 12px 26px -12px rgba(33,27,52,.18)}
  .starter-art{display:flex;flex-direction:column;justify-content:space-between;gap:.65rem;min-height:11.2rem;padding:.9rem 1rem .9rem;background:#f1ebfc;border-bottom:1px solid var(--sin-border);color:#392668}
  .starter[data-kind="data"] .starter-art{background:#e8f5f0;color:#254d40}
  .starter[data-kind="content"] .starter-art{background:#f8eee6;color:#674532}
  .starter-meta{display:flex;align-items:center;justify-content:space-between;gap:.4rem;font-size:.72rem;font-weight:700}
  .starter-meta-left{display:inline-flex;align-items:center;gap:.45rem;min-width:0}
  .starter-monogram{display:grid;place-items:center;width:1.65rem;height:1.65rem;flex:none;border-radius:.45rem;font-size:.72rem;font-weight:780;letter-spacing:-.02em;line-height:1}
  .starter-swatches{display:inline-flex;align-items:center;gap:.22rem;flex:none}
  .starter-swatches>span{width:.5rem;height:.5rem;border-radius:50%;border:1px solid rgba(15,23,42,.15)}
  .starter-badge{display:inline-block;padding:.15rem .45rem;border:1px solid var(--sin-border);border-radius:999px;background:#ffffffcc;color:inherit}
  .starter-preview{display:grid;border:1px solid var(--sin-border);border-radius:.65rem;background:rgba(255,255,255,.88);overflow:hidden;box-shadow:0 2px 6px -2px rgba(15,23,42,.08)}
  .starter-preview-workspace{grid-template-columns:3.5rem minmax(0,1fr)}
  .starter-mini-rail{display:flex;flex-direction:column;gap:.35rem;padding:.72rem .5rem;border-inline-end:1px solid var(--sin-border)}
  .starter-mini-rail span{display:block;height:.34rem;border-radius:999px}
  .starter-mini-rail span:first-child{width:100%}
  .starter-mini-rail span+span{width:80%}
  .starter-mini-topbar{display:flex;align-items:center;justify-content:flex-end;gap:.35rem;padding:.45rem .72rem;border-bottom:1px solid var(--sin-border)}
  .starter-mini-topbar span{width:1.4rem;height:.3rem;border-radius:999px}
  .starter-mini-main{display:grid;gap:.48rem;padding:.72rem .82rem;min-width:0}
  .starter-mini-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,4.2rem),1fr));gap:.35rem;margin-top:.12rem}
  .starter-mini-metrics>div{display:grid;gap:.08rem;padding:.34rem .45rem;border:1px solid var(--sin-border);border-radius:.4rem}
  .starter-mini-metrics strong{font-size:.82rem;font-weight:750;line-height:1.1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  .starter-mini-metrics span{font-size:.63rem;line-height:1.2;color:var(--sin-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .starter-art strong{font-size:1.05rem;font-weight:735;letter-spacing:-.028em;line-height:1.18;text-wrap:balance;overflow-wrap:anywhere}
  .starter-art ul{display:flex;flex-wrap:wrap;gap:.25rem;margin:0;padding:0;list-style:none}
  .starter-art li{min-width:0;padding:.18rem .4rem;border:1px solid var(--sin-border);border-radius:.35rem;background:#ffffffd6;font-size:.68rem;font-weight:650;overflow-wrap:anywhere}
  .starter-body{display:flex;flex:1;flex-direction:column;align-items:stretch;padding:1.05rem}
  .starter h3{margin:0;font-size:1.15rem;letter-spacing:-.026em}
  .starter .starter-audience{margin:.35rem 0 0;color:var(--sin-text);font-size:.82rem}
  .starter p{margin:.42rem 0 .9rem;color:var(--sin-muted);font-size:.87rem}
  .starter-actions{display:grid;gap:.45rem;margin-top:auto;padding-top:.85rem;border-top:1px solid var(--sin-border)}
  .starter-actions-primary{display:flex;align-items:center;flex-wrap:wrap;gap:.45rem}
  .starter-links{display:flex;align-items:center;flex-wrap:wrap;gap:.2rem .75rem}
  .starter-link{display:inline-flex;align-items:center;min-height:1.95rem;padding:.15rem .35rem;border-radius:.4rem;color:var(--sin-muted);font-size:.81rem;font-weight:630;text-decoration:none}
  .starter-link:hover{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
  details{margin-top:1rem}summary{cursor:pointer}
  .error{padding:.8rem 1rem;border:1px solid #be8869;border-radius:.65rem;background:#fff3e9;color:#662d18}
  .save-status{margin:.65rem 0;color:var(--sin-muted);font-size:.92rem}
  .revisions{margin:.65rem 0 0;padding:0;list-style:none}
  .revision{display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap;padding:.55rem 0;border-top:1px solid var(--sin-border)}
  .revision span{overflow-wrap:anywhere}
  .revision-review iframe{display:block;width:100%;height:42rem;max-height:72vh;border:1px solid var(--sin-input-border);border-radius:.8rem}
  .revision-review iframe.phone{width:min(100%,390px);margin-inline:auto}
  .preview-switcher{display:inline-flex;gap:.28rem;padding:.25rem;border:1px solid var(--sin-border);border-radius:.7rem;background:var(--sin-surface)}
  .preview-switcher a{padding:.35rem .68rem;border-radius:.45rem;text-decoration:none;font-size:.88rem;font-weight:640}
  .preview-switcher a[aria-current="true"]{background:var(--sin-accent-surface);color:var(--sin-accent-text);font-weight:720}
  .starter-contract{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.6rem 1.1rem;margin:0}
  .starter-contract dt{color:var(--sin-muted);font-size:.8rem;font-weight:650}
  .starter-contract dd{margin:.12rem 0 0}
  .inline-form{display:inline}
  .revision-review code{white-space:pre-wrap;overflow-wrap:anywhere}
  .revision-review .diff>li{margin:.65rem 0}
  .handoff{max-width:55rem}.handoff .card{margin-block:1rem}
  .handoff h1{font-size:clamp(2rem,6vw,3.4rem)}.handoff pre{max-height:22rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:.75rem;background:var(--sin-canvas);border-radius:.55rem}
  .handoff .test-table{overflow:auto}.handoff table{width:100%;border-collapse:collapse}
  .handoff th,.handoff td{text-align:left;padding:.5rem;border-bottom:1px solid var(--sin-border)}
  .handoff code{overflow-wrap:anywhere}.handoff textarea{resize:vertical}
  .recovery{margin-top:.75rem;padding:.75rem;border:1px solid var(--sin-input-border);border-radius:.65rem}
  .recovery dl{margin:.6rem 0}.recovery dd{margin:0 0 .6rem;white-space:pre-wrap;overflow-wrap:anywhere}
  @media(max-width:760px){.starter-grid{grid-template-columns:minmax(0,1fr)}}
  @media(max-width:450px){.bar div{min-height:3.75rem}.mode{display:none}}
  @media(prefers-color-scheme:dark){
    :root{--sin-canvas:#101525;--sin-surface:#192237;--sin-text:#f2f4ff;--sin-muted:#c0cbe2;--sin-border:#344363;--sin-input-border:#8c9bbb;--sin-accent:#b6a8ff;--sin-accent-surface:#322858;--sin-accent-text:#f2eeff;--sin-focus:#d4caff;--sin-success-surface:#133829;--sin-success-text:#86efac;--sin-warning-surface:#3f2b0d;--sin-warning-text:#fcd34d;--sin-danger-surface:#451822;--sin-danger-text:#fda4af}
    .bar{background:rgba(25,34,55,.86)}
    button,.button{color:#101525}
    .secondary{color:var(--sin-accent-text)}
    .error{background:#3a1d19;border-color:#9b5642;color:#ffd8cc}
    .starter{box-shadow:0 2px 10px rgba(0,0,0,.35)}
  }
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

function studioPage(starterCards, draft, revision, error, goal = '', actor = null, provider = false, local = null, showcase = false, recovery = [], importState, modelConnection = null) {
  const version = '<input type="hidden" name="revision" value="' + revision + '">';
  const { content, workflow } = editableBlocks(draft);
  const editFields = (content ? '<label for="headline">Home headline</label><input id="headline" name="headline" required maxlength="200" value="' +
    esc(content.heading) + '"><label for="copy">Page text</label><textarea id="copy" name="copy" required maxlength="' +
    (content.type === 'operations-overview' ? '1000' : '4000') + '">' + esc(content.body) + '</textarea>' : '') +
    (workflow ? '<label for="field-label">Request field label</label><input id="field-label" name="fieldLabel" required maxlength="200" value="' +
      esc(workflow.fieldLabel) + '">' : '');
  const options = designs.map(([key, label]) => '<option value="' + key + '"' +
    ((draft?.presentation ?? '') === key ? ' selected' : '') + '>' + label + '</option>').join('');
  const starterCard = card => {
    const themeEntry = flagshipThemes[card.appId];
    const theme = themeEntry?.tokens;
    const artStyle = theme ? ' style="background:' + theme.accentSurface + ';color:' + theme.text + ';border-bottom-color:' + theme.border + '"' : '';
    const pillStyle = theme ? ' style="background:' + theme.surface + ';color:' + theme.accentText + ';border-color:' + theme.border + '"' : '';
    const monogramStyle = theme ? ' style="background:' + theme.accent + ';color:' + theme.canvas + '"' : '';
    const previewStyle = theme ? ' style="background:' + theme.canvas + ';color:' + theme.text + ';border-color:' + theme.border + '"' : '';
    const railStyle = theme ? ' style="background:' + theme.navigationSurface + ';border-color:' + theme.border + '"' : '';
    const titleStyle = themeEntry?.typography === 'editorial' ? ' style="font-family:Iowan Old Style,Palatino Linotype,Palatino,Georgia,serif"' : '';
    const chipStyle = theme ? ' style="background:' + theme.surface + ';color:' + theme.accentText + ';border-color:' + theme.border + '"' : '';
    const metricCardStyle = theme ? ' style="background:' + theme.surface + ';border-color:' + theme.border + '"' : '';
    const metricValStyle = theme ? ' style="color:' + theme.accentText + '"' : '';
    const metricTiles = (card.miniMetrics ?? []).map(metric =>
      '<div' + metricCardStyle + '><strong' + metricValStyle + '>' + esc(metric.value) + '</strong><span>' + esc(metric.label) + '</span></div>'
    ).join('');
    const swatches = theme ? '<span class="starter-swatches" aria-hidden="true">' +
      '<span style="background:' + theme.canvas + '"></span>' +
      '<span style="background:' + theme.navigationSurface + '"></span>' +
      '<span style="background:' + theme.accent + '"></span></span>' : '';
    const miniFrame = card.kind === 'content'
      ? '<div class="starter-preview starter-preview-editorial"' + previewStyle + '>' +
          '<div class="starter-mini-topbar" aria-hidden="true"' + railStyle + '>' +
            (theme ? '<span style="background:' + theme.accent + '"></span><span style="background:' + theme.border + '"></span><span style="background:' + theme.border + '"></span>' : '') +
          '</div>' +
          '<div class="starter-mini-main"><strong' + titleStyle + '>' + esc(card.title) + '</strong><ul>' +
            card.pages.map(title => '<li' + chipStyle + '>' + esc(title) + '</li>').join('') +
          '</ul><div class="starter-mini-metrics">' + metricTiles + '</div></div></div>'
      : '<div class="starter-preview starter-preview-workspace"' + previewStyle + '>' +
          '<div class="starter-mini-rail" aria-hidden="true"' + railStyle + '>' +
            (theme ? '<span style="background:' + theme.accent + '"></span><span style="background:' + theme.border + '"></span><span style="background:' + theme.border + '"></span>' : '') +
          '</div>' +
          '<div class="starter-mini-main"><strong' + titleStyle + '>' + esc(card.title) + '</strong><ul>' +
            card.pages.map(title => '<li' + chipStyle + '>' + esc(title) + '</li>').join('') +
          '</ul><div class="starter-mini-metrics">' + metricTiles + '</div></div></div>';
    return `
    <form class="starter" data-kind="${card.kind}" method="post" action="${route}/template">
      ${version}<input type="hidden" name="template" value="${card.id}">
      <div class="starter-art" aria-label="Template preview"${artStyle}>
        <div class="starter-meta">
          <span class="starter-meta-left">
            <span class="starter-monogram" aria-hidden="true"${monogramStyle}>${esc(appMonogram(card.name))}</span>
            <span class="starter-badge"${pillStyle}>v${esc(card.version)} · ${esc(card.kind)}</span>
          </span>
          ${swatches}
        </div>
        ${miniFrame}
      </div>
      <div class="starter-body"><h3>${esc(card.name)}</h3>
        <p class="starter-audience"><strong>For:</strong> ${esc(card.audience)}</p>
        <p>${esc(card.job)}</p>
        <div class="starter-actions">
          <div class="starter-actions-primary"><button type="submit" aria-label="Use ${esc(card.name)} template">Use template</button>
            <a class="button secondary" href="${route}/starter-preview/${card.id}">Preview starter</a></div>
          <div class="starter-links"><a class="starter-link" href="${builderPath}#starter=${card.id}" aria-label="Open ${esc(card.name)} in Visual Builder">Visual Builder</a>
            <a class="starter-link" href="${blueprints}/${card.id}" aria-label="View blueprint for ${esc(card.name)}">View blueprint</a>
            <a class="starter-link" href="${remixStarterPath(card.id)}" aria-label="Remix ${esc(card.name)} with AI">Remix with AI</a></div>
        </div>
      </div>
    </form>`;
  };
  const featuredStarters = starterCards.filter(card => card.showcase).map(starterCard).join('');
  const moreStarters = starterCards.filter(card => !card.showcase).map(starterCard).join('');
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
    '</div><h3 class="starter-group">Featured walkthroughs</h3><div class="starter-grid">' + featuredStarters + '</div>' +
    '<h3 class="starter-group">More operational and reference starters</h3><div class="starter-grid">' + moreStarters + '</div></section>';
  const connected = modelConnection?.configured && modelConnection.status !== 'revoked';
  const drafts = '<div class="grid"><section class="card"><h2>Start a draft</h2><form method="post" action="' + route + '/draft">' +
    version + '<label for="goal">What do you want to build?</label><textarea id="goal" name="goal" required maxlength="2000" aria-describedby="examples">' +
    esc(goal) + '</textarea><p class="hint" id="examples">Try: Create an approval tracker called “Equipment Requests” for “Equipment needed”.</p>' +
    (draft ? '<p class="hint">A new draft replaces this one. ' + storageNotice + '</p>' : '') +
    '<div class="actions"><button type="submit">Create draft offline</button>' +
    (provider ? '<button class="secondary" type="submit" formaction="' + route + '/model-draft" aria-describedby="model-note">Create with configured model</button>' : '') +
    (connected ? '<button class="secondary" type="submit" formaction="' + modelPath + '/prepare" aria-describedby="connected-model-note">Prepare with connected model</button>' : '') +
    '</div>' + (provider ? '<p class="hint" id="model-note">The model option sends this prompt and the runtime capabilities to your configured provider. Do not include secrets or private data.</p>' : '') +
    (connected ? '<p class="hint" id="connected-model-note">Connected to <strong>' + esc(modelConnection.model) + '</strong> (' + esc(modelConnection.providerLabel) + ', status: ' + esc(modelConnection.status) + '). Review the provider and exact context before sending.</p>' : '') +
    '</form><div class="actions"><a href="' + guidePath + '">Guided creation</a><a href="' + handoffPath + '">Use your own AI chat</a><a href="' + modelPath + '">' + (connected ? 'Manage connected model (' + esc(modelConnection.model) + ')' : 'Connect model') + '</a></div><details id="studio-import"' + (importState?.retry ? ' open' : '') + '><summary>Import a blueprint file</summary>' +
    '<p class="hint">Import replaces the open draft. ' + storageNotice + '</p>' +
    '<form method="post" enctype="multipart/form-data" action="' + route + '/import">' + version +
    '<label for="file">Blueprint file</label><input id="file" name="blueprint" type="file" accept=".json,application/json" required>' +
    '<button class="secondary" type="submit">Import draft</button></form></details></section>' +
    '<section class="card"><p class="card-title">Current draft</p>' +
    (draft ? '<h2' + (local?.active ? ' id="studio-draft-title"' : '') + '>' + esc(draft.title) + '</h2><div class="actions">' + openPreview +
      '<a class="button secondary" href="' + structurePath + '">Edit structure</a>' +
      '<a class="button secondary" href="' + mappingPath + '">Data mapping</a>' +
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
        '<button id="studio-discard" class="secondary" type="button">Discard recovered edits</button></div></section>' : '') +
      '<div class="actions">' +
      '<form class="inline-form" method="post" action="' + route + '/reset-preview">' + version + '<input type="hidden" name="preset" value="sample"><button class="secondary" type="submit">Reset sample data</button></form>' +
      '<form class="inline-form" method="post" action="' + route + '/reset-preview">' + version + '<input type="hidden" name="preset" value="blank"><button class="secondary" type="submit">Clear preview data</button></form></div>' :
      '<h2>No draft yet</h2><p class="muted">Choose a template, write a prompt, or import a blueprint to get started.</p>') +
    '</section></div>';
  const recoveryPanel = recovery.length ? '<section class="card" aria-label="Edits not saved"><h2>Edits not saved</h2>' +
    '<p>These are the values from your submission. Reopen the current draft and copy over only the changes you want to keep.</p>' +
    recovery.map(([label, value]) => '<label>' + esc(label) + '<textarea readonly rows="2">' + esc(value) +
      '</textarea></label>').join('') + '</section>' : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '">' + sinthetoMark + '<span>Sintheto Studio</span></a>' +
    '<nav class="bar-nav" aria-label="Studio"><a class="showcase-link" href="' + builderPath + '">Visual Builder</a>' +
    '<a class="showcase-link" href="' + docsPath + '">Docs</a>' +
    (showcase ? '<a class="showcase-link" href="/">Back to showcase</a>' : '<span class="mode">Local workspace</span>') +
    '</nav></div></header><main>' +
    '<header class="intro"><h1>Build the app. <em>Keep the blueprint.</em></h1>' +
    '<p class="muted">Start with a working template, or describe what you need. Try it with sample data and export the blueprint when it’s ready.</p>' +
    '<div class="actions"><a class="button" href="' + builderPath + '">Open Visual Builder</a></div></header>' +
    (error ? '<p id="studio-error" role="alert" class="error">' + esc(error) +
      (importState?.retry ? ' <a href="#studio-import">Choose another file</a>' : '') + '</p>' : '') +
    (importState?.pending ? '<p><a href="' + repairPath + '">Review pending import</a></p>' : '') + recoveryPanel +
    (draft ? drafts + (local ? '<div class="grid">' + savePanel + savedList + '</div>' : '') + gallerySection :
      savedList + gallerySection + drafts) + '</main>' + (local?.active ? '<script type="module" src="' + route + '/editor.js"></script>' : '') + '</body></html>';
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

function modelConnectionPage({ version, connection, pending, message, notice, draft, goal = '' }) {
  const hidden = (name, value) => '<input type="hidden" name="' + name + '" value="' + esc(value) + '">';
  const statusLabels = {
    disconnected: 'Not connected',
    untested: 'Configured (not tested yet)',
    connected: 'Connected and verified',
    invalid: 'Connection check failed',
    expired: 'Credential expired or rejected',
    revoked: 'Revoked'
  };
  const providerOptions = Object.values(modelProviders).map(spec =>
    '<option value="' + esc(spec.id) + '"' + (connection.provider === spec.id ? ' selected' : '') + '>' + esc(spec.label) + '</option>'
  ).join('');
  const datalist = connection.availableModels.length
    ? '<datalist id="studio-model-list">' + connection.availableModels.map(id => '<option value="' + esc(id) + '">').join('') + '</datalist>'
    : '';
  const statusCard = '<section class="card" aria-labelledby="model-status-heading"><h2 id="model-status-heading">Connection status</h2>' +
    '<dl class="starter-contract">' +
    '<div><dt>State</dt><dd><strong>' + esc(statusLabels[connection.status] ?? connection.status) + '</strong></dd></div>' +
    (connection.configured ? '<div><dt>Provider</dt><dd>' + esc(connection.providerLabel) + '</dd></div>' +
      '<div><dt>Endpoint</dt><dd><code>' + esc(connection.baseUrl) + '</code></dd></div>' +
      '<div><dt>Model</dt><dd><code>' + esc(connection.model) + '</code></dd></div>' +
      '<div><dt>Credential</dt><dd>' + esc(connection.keyHint) + '</dd></div>' +
      (connection.testedAt ? '<div><dt>Last tested</dt><dd>' + esc(connection.testedAt) + '</dd></div>' : '') : '') +
    '</dl>' +
    (connection.lastError ? '<p role="alert" class="error">' + esc(connection.lastError) + '</p>' : '') +
    (connection.availableModels.length ? '<p class="hint">Available models: ' + connection.availableModels.slice(0, 12).map(id => '<code>' + esc(id) + '</code>').join(', ') + '</p>' : '') +
    (connection.configured ? '<div class="actions">' +
      '<form class="inline-form" method="post" action="' + modelPath + '/test">' + hidden('revision', version) +
      '<button class="secondary" type="submit">Test connection</button></form>' +
      '<form class="inline-form" method="post" action="' + modelPath + '/revoke">' + hidden('revision', version) +
      '<button class="secondary" type="submit">Revoke connection</button></form></div>' : '') +
    '</section>';
  const reviewCard = pending ? '<section class="card" aria-labelledby="model-review-heading">' +
    '<h2 id="model-review-heading">Review before sending</h2>' +
    '<p>Nothing has been sent yet. Confirm the target endpoint and exact outbound JSON below before approving this call.</p>' +
    '<dl class="starter-contract">' +
    '<div><dt>Target provider</dt><dd>' + esc(pending.connection.providerLabel) + '</dd></div>' +
    '<div><dt>Endpoint</dt><dd><code>' + esc(pending.connection.baseUrl) + '</code></dd></div>' +
    '<div><dt>Model</dt><dd><code>' + esc(pending.connection.model) + '</code></dd></div>' +
    '<div><dt>Included context</dt><dd>' + (pending.isEdit ? 'Goal, capability catalog, and current blueprint (' + esc(pending.request.base.title) + ')' : 'Goal and capability catalog only') + '. Stored records, preview data, and credentials are never sent.</dd></div>' +
    '</dl><pre tabindex="0" aria-label="Exact outbound JSON sent to model"><code>' + esc(JSON.stringify(pending.request, null, 2)) + '</code></pre>' +
    '<div class="actions">' +
    '<form class="inline-form" method="post" action="' + modelPath + '/send">' + hidden('revision', version) + hidden('token', pending.token) +
    '<button type="submit">Approve and send to model</button></form>' +
    '<form class="inline-form" method="post" action="' + modelPath + '/cancel">' + hidden('revision', version) + hidden('token', pending.token) +
    '<button class="secondary" type="submit">Cancel</button></form></div></section>' : '';
  const prepareCard = connection.configured && connection.status !== 'revoked' ? '<section class="card" aria-labelledby="model-prepare-heading">' +
    '<h2 id="model-prepare-heading">Prepare a model call</h2>' +
    '<form method="post" action="' + modelPath + '/prepare">' + hidden('revision', version) +
    '<label for="model-goal">What should the model create or change?</label>' +
    '<textarea id="model-goal" name="goal" required maxlength="2000">' + esc(goal) + '</textarea>' +
    '<label for="model-mode">Blueprint context</label><select id="model-mode" name="mode"><option value="create">Start a new app</option>' +
    (draft ? '<option value="edit">Edit the current draft: ' + esc(draft.title) + '</option>' : '') +
    '</select><button type="submit">Review what will be sent</button></form></section>' : '';
  const connectCard = '<section class="card" aria-labelledby="model-connect-heading"><h2 id="model-connect-heading">' +
    (connection.configured ? 'Update or reconnect model' : 'Connect a hosted or local model') + '</h2>' +
    '<p class="hint">Credentials stay in Studio server memory for this session only and are never saved into blueprints, exports, drafts, or app records. Hosted endpoints require HTTPS (or loopback HTTP for local gateways); Ollama requires loopback HTTP (for example <code>http://127.0.0.1:11434</code>).</p>' +
    '<form method="post" action="' + modelPath + '/connect">' + hidden('revision', version) +
    '<label for="model-provider">Provider</label><select id="model-provider" name="provider">' + providerOptions + '</select>' +
    '<label for="model-url">Endpoint base URL (leave blank for provider default)</label>' +
    '<input id="model-url" name="baseUrl" type="url" maxlength="300" value="' + esc(connection.baseUrl ?? '') + '" placeholder="https://api.openai.com/v1 or http://127.0.0.1:11434">' +
    '<label for="model-name">Model ID</label>' +
    '<input id="model-name" name="model" maxlength="120"' + (connection.availableModels.length ? ' list="studio-model-list"' : '') +
    ' value="' + esc(connection.model ?? '') + '" placeholder="gpt-4o-mini, gemini-2.5-flash, or llama3.2">' + datalist +
    '<label for="model-key">API key (hosted providers only' + (connection.configured && connection.requiresKey ? '; leave blank to keep current credential on same endpoint' : '') + ')</label>' +
    '<input id="model-key" name="apiKey" type="password" autocomplete="off" maxlength="500">' +
    '<button type="submit">' + (connection.configured ? 'Save and reconnect' : 'Save connection') + '</button></form></section>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Connect model | Sintheto Studio</title><style>' + css + '</style></head><body><header class="bar"><div>' +
    '<a class="brand" href="' + route + '">' + sinthetoMark + 'Back to Studio</a></div></header><main class="handoff">' +
    '<h1>Connect your own model</h1><p>Configure a hosted or local endpoint for Studio authoring. Apps produced here always run without a model connection or credentials.</p>' +
    (notice ? '<p role="status" class="recovery">' + esc(notice) + '</p>' : '') +
    (message ? '<p role="alert" class="error">' + esc(message) + '</p>' : '') +
    statusCard + reviewCard + prepareCard + connectCard + '</main></body></html>';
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

async function readStudioJson(req) {
  const limit = maxBlueprintBytes + 16384;
  const contentType = req.headers['content-type'] ?? '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw Object.assign(new Error('Expected application/json request body.'), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('The JSON payload exceeds the Studio limit.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Request body is not valid JSON.'), { status: 400 });
  }
}

function jsonResponse(status, body) {
  return {
    status,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json; charset=utf-8' }
  };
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

export function createStudioServer(options) {
  return studioRuntime(options);
}

export function mountShowcaseStudio(server, draftDirectory, target, rehearseIntegrations) {
  return studioRuntime({ draftDirectory, target, rehearseIntegrations }, server);
}

function defaultMappingState(draft, connectors) {
  const conn = connectors[0];
  const opEntry = conn ? Object.entries(conn.operations)[0] : null;
  const entity = draft?.entities?.[0];
  const sourceFields = opEntry ? Object.keys(opEntry[1].rows ?? opEntry[1].result ?? {}) : [];
  const targetFields = entity?.fields ?? [];
  const fields = targetFields.map((field, index) => ({
    source: sourceFields[index] ?? sourceFields[0] ?? '',
    target: field.id,
    convert: field.type === 'number' ? 'number' : field.type === 'boolean' ? 'boolean' : field.type === 'date' ? 'date' : 'trim',
    defaultValue: ''
  }));
  const sampleRow = Object.fromEntries(sourceFields.map((name, i) => [name, i === 0 ? 'sample-1' : 'value']));
  return {
    id: 'external-sync',
    connector: conn?.name ?? '',
    operation: opEntry?.[0] ?? '',
    entity: entity?.id ?? '',
    matchSource: sourceFields[0] ?? '',
    matchTarget: targetFields[0]?.id ?? '',
    onDuplicate: 'flag',
    fields,
    sampleRowsText: JSON.stringify([sampleRow], null, 2)
  };
}

function studioRuntime({ propose, modelTimeoutMs = 30_000, draftDirectory, target, rehearseIntegrations, connectors } = {}, server) {
  if (propose !== undefined && typeof propose !== 'function') throw new TypeError('Studio propose must be a function');
  if (!Number.isInteger(modelTimeoutMs) || modelTimeoutMs < 1 || modelTimeoutMs > 120_000) {
    throw new RangeError('Studio model timeout must be between 1 and 120000 milliseconds');
  }
  const model = propose && modelAdapter(propose, modelTimeoutMs);
  const modelManager = createStudioModelManager({ timeoutMs: modelTimeoutMs });
  let modelPending = false;
  const workspace = createPreviewWorkspace({ target, rehearseIntegrations, appThemes: flagshipThemes });
  const savedDrafts = draftDirectory === undefined ? null : createStudioDraftStore(draftDirectory, workspace.registry);
  const boot = randomUUID() + ':';
  const demos = server ? createDemoIdentity({ cookieName: 'sin_showcase_demo', path: route }) : createDemoIdentity();
  let revision = 0;
  let starterFixtures = [];
  let activeStarterId = null;
  let active = null;
  let structureChange = null;
  let pendingImport = null;
  let pendingHandoff = null;
  let pendingGuide = null;
  let pendingModelCall = null;
  let modelNotice = '';
  let pendingMapping = null;
  let mappingNotice = '';
  const availableConnectors = () => {
    const installed = [...workspace.registry.catalogConnectors(), ...(connectors ?? [])];
    if (installed.length) return installed;
    const demo = mockCatalogPack.connectors['demo-catalog'];
    return [{
      name: 'demo-catalog',
      permissions: demo.permissions,
      operations: { list: { mode: 'read', input: demo.operations.list.input, rows: demo.operations.list.rows } }
    }];
  };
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
        { pending: importCurrent(), retry: action === '/import' && status >= 400 }, modelManager.status()), autosave: Boolean(active) };
    };
    const showModel = (status, message, notice, goal) => {
      if (pendingModelCall && pendingModelCall.version !== structureVersion()) pendingModelCall = null;
      return {
        status,
        body: modelConnectionPage({
          version: editorVersion(),
          connection: modelManager.status(),
          pending: pendingModelCall,
          message,
          notice,
          draft: workspace.current(),
          goal
        })
      };
    };
    const showMapping = (status, error, notice) => {
      if (pendingMapping && pendingMapping.version !== structureVersion()) pendingMapping = null;
      const draft = workspace.current();
      const catalog = availableConnectors();
      const state = pendingMapping?.state ?? defaultMappingState(draft, catalog);
      return {
        status,
        body: renderMappingStudioPage({
          route,
          css,
          version: editorVersion(),
          draft,
          connectors: catalog,
          state,
          preview: pendingMapping?.preview ?? null,
          error,
          notice
        })
      };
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
      if (url.pathname === builderScriptPath) {
        return { status: 200, body: builderScript, headers: { 'content-type': 'text/javascript; charset=utf-8' } };
      }
      if (url.pathname === builderPath) {
        const staticExport = url.searchParams.get('static') === '1';
        const catalog = await loadStarterCatalog(workspace.registry);
        const starters = (await Promise.all(catalog.map(async item => {
          const definition = await loadStarterBlueprint(item.id);
          return definition ? { id: item.id, name: item.name, kind: item.kind, audience: item.audience, definition } : null;
        }))).filter(Boolean);
        return {
          status: 200,
          body: renderBuilderPage({
            starters,
            initialDraft: staticExport ? null : workspace.current(),
            localMode: !staticExport,
            revision: editorVersion(),
            previewHref: server ? studioPreviewPath : previewPath,
            installedCapabilities: staticExport ? null : workspace.registry.catalogEntries().map(entry => entry.type),
            showcase: Boolean(server)
          }),
          allowScript: true,
          autosave: !staticExport
        };
      }
      if (url.pathname === modelPath) {
        const notice = modelNotice;
        modelNotice = '';
        return showModel(200, undefined, notice);
      }
      if (url.pathname === mappingPath) {
        const notice = mappingNotice;
        mappingNotice = '';
        return showMapping(200, undefined, notice);
      }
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
      const starterRoute = /^\/(starter-preview|starter-view)\/([a-z0-9-]+)(?:\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?)?$/.exec(action);
      if (starterRoute) {
        const [, kind, starterId, appId, pageId] = starterRoute;
        const manifest = await loadStarterManifest(starterId, workspace.registry);
        const starter = manifest && await loadStarter(starterId);
        if (!starter) return screen(404, 'Starter preview not found.');
        const definition = validate(starter.definition, workspace.registry);
        const prefix = route + '/starter-view/' + starterId;
        if (kind === 'starter-view') {
          const selected = appId === definition.id && appPages(definition)
            .find(page => page.id === (pageId ?? 'home') && !page.recordSource);
          if (!selected) return screen(404, 'That starter preview page is not available.');
          const dark = url.searchParams.get('theme') === 'dark';
          const flagship = Object.hasOwn(flagshipThemes, appId) ? flagshipThemes[appId] : null;
          const theme = dark
            ? createTheme({ base: 'midnight', typography: flagship?.typography, density: flagship?.density }, workspace.registry)
            : flagship ? createTheme(flagship, workspace.registry) : undefined;
          const readRecords = id => starter.fixtures.filter(item => item.scope === 'workflow' && item.collection === id).flatMap(item => item.rows);
          const readEntity = id => starter.fixtures.filter(item => item.scope === 'entity' && item.collection === id).flatMap(item => item.rows);
          const actor = definition.access ? { id: 'starter-preview', roles: definition.access.readRoles } : null;
          return { status: 200, headers: {
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'"
          }, body: render(definition, selected, workspace.registry, readRecords, undefined, {
            actor, preview: true, appPrefix: prefix, entities: entityCollection(definition), readEntity
          }, theme) };
        }
        if (appId) return screen(404, 'Starter preview page not found.');
        const phone = url.searchParams.get('device') === 'phone';
        const dark = url.searchParams.get('theme') === 'dark';
        const previewQuery = (deviceVal, darkVal) => {
          const params = new URLSearchParams();
          params.set('device', deviceVal);
          if (darkVal) params.set('theme', 'dark');
          return '?' + params;
        };
        const toggle = (value, label, current) =>
          '<a href="' + previewQuery(value, dark) + '"' + (current ? ' aria-current="true"' : '') + '>' + label + '</a>';
        const toggleTheme = (darkVal, label, current) =>
          '<a href="' + previewQuery(phone ? 'phone' : 'desktop', darkVal) + '"' + (current ? ' aria-current="true"' : '') + '>' + label + '</a>';
        const notes = manifest.upgradeNotes.map(note =>
          '<li><strong>v' + esc(note.version) + '</strong>: ' + esc(note.summary) + ' <span class="hint">(' + esc(note.migration) + ')</span></li>').join('');
        return { status: 200, headers: {
          'content-security-policy': "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
        }, body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<title>Preview starter | ' + esc(manifest.name) + '</title><style>' + css + '</style></head><body><header class="bar"><div>' +
          '<a class="brand" href="' + route + '#starter-title">' + sinthetoMark + 'Back to Studio</a>' +
          '<a class="showcase-link" href="' + blueprints + '/' + esc(starterId) + '">View blueprint</a></div></header>' +
          '<main class="revision-review"><h1>' + esc(manifest.name) + ' <span class="hint">v' + esc(manifest.version) + '</span></h1>' +
          '<p>' + esc(manifest.job) + ' Previewing this starter does not change your open draft.</p>' +
          '<div class="actions">' +
          '<form class="inline-form" method="post" action="' + route + '/template"><input type="hidden" name="revision" value="' + editorVersion() + '">' +
          '<input type="hidden" name="template" value="' + esc(starterId) + '"><input type="hidden" name="preset" value="sample">' +
          '<button type="submit">Use starter with sample data</button></form>' +
          '<form class="inline-form" method="post" action="' + route + '/template"><input type="hidden" name="revision" value="' + editorVersion() + '">' +
          '<input type="hidden" name="template" value="' + esc(starterId) + '"><input type="hidden" name="preset" value="blank">' +
          '<button class="secondary" type="submit">Start blank (your own data)</button></form>' +
          '<nav class="preview-switcher" aria-label="Preview width">' + toggle('desktop', 'Desktop', !phone) + toggle('phone', 'Phone', phone) + '</nav>' +
          '<nav class="preview-switcher" aria-label="Preview theme">' + toggleTheme(false, 'Light', !dark) + toggleTheme(true, 'Dark', dark) + '</nav>' +
          '</div><iframe class="' + (phone ? 'phone' : 'desktop') + '" title="Read-only preview of ' + esc(manifest.name) + '" sandbox="" src="' +
          esc(pagePath(definition.id, 'home', undefined, prefix) + (dark ? '?theme=dark' : '')) + '"></iframe>' +
          '<section class="card" aria-labelledby="preview-contract"><h2 id="preview-contract">Delivery contract</h2><dl class="starter-contract">' +
          '<div><dt>Audience</dt><dd>' + esc(manifest.audience) + '</dd></div>' +
          '<div><dt>Capabilities</dt><dd>' + esc(manifest.capabilities.join(', ')) + '</dd></div>' +
          '<div><dt>Setup fields</dt><dd>' + esc(manifest.setupFields.join(', ')) + '</dd></div>' +
          '<div><dt>Reset behavior</dt><dd>' + esc(manifest.resetBehavior) + '</dd></div></dl>' +
          '<h3>Upgrade notes</h3><ul>' + notes + '</ul></section></main></body></html>' };
      }
      const match = matchBlueprintRoute(url.pathname, blueprints);
      if (match) {
        const starter = await loadStarterBlueprint(match.id);
        if (!starter) return screen(404, 'Starter blueprint not found.');
        const definition = validate(starter, workspace.registry);
        if (match.download) return blueprintDownload(definition);
        const manifest = await loadStarterManifest(match.id, workspace.registry);
        return { ...blueprintPage(definition, workspace.registry, {
          href: url.pathname, back: route + '#starter-title', backLabel: 'Studio templates', remix: remixStarterPath(match.id),
          starter: { ...manifest, previewHref: route + '/starter-preview/' + match.id }
        }), allowScript: true };
      }
      return screen(404, 'Studio page not found.');
    }
    if (url.pathname === mappingPath + '/preview' || url.pathname === mappingPath + '/reconcile') {
      if (req.headers.origin !== url.origin) return showMapping(403, 'Submit from the Studio page.');
      const draft = workspace.current();
      if (!draft) return showMapping(404, 'Create or import a draft first.');
      try {
        const form = await readStudioForm(req, false);
        if (form.get('revision') !== editorVersion()) {
          return showMapping(409, 'The draft changed. Reload the mapping view before continuing.');
        }
        const catalog = availableConnectors();
        if (url.pathname === mappingPath + '/preview') {
          const [connectorName, operationId] = String(form.get('connectorOp') ?? '').split('.');
          const connector = catalog.find(item => item.name === connectorName);
          const operation = connector?.operations?.[operationId];
          const entityId = form.get('entity');
          const entity = (draft.entities ?? []).find(item => item.id === entityId);
          const count = Math.min(Math.max(Number.parseInt(form.get('fieldCount') ?? '0', 10) || 0, 1), 100);
          const fields = [];
          for (let i = 0; i < count; i++) {
            const source = form.get('source_' + i)?.trim();
            const targetField = form.get('target_' + i)?.trim();
            const convert = form.get('convert_' + i)?.trim() || 'none';
            const defaultValue = form.get('default_' + i)?.trim();
            if (source && targetField) {
              fields.push({
                source,
                target: targetField,
                convert,
                ...(defaultValue ? { defaultValue } : {})
              });
            }
          }
          const rawRows = JSON.parse(form.get('sampleRows') || '[]');
          const mappingSpec = validateConnectorMapping({
            id: form.get('mappingId')?.trim() || 'external-sync',
            connector: connectorName,
            operation: operationId,
            entity: entityId,
            matchOn: {
              sourceField: form.get('matchSource')?.trim(),
              targetField: form.get('matchTarget')?.trim()
            },
            onDuplicate: form.get('onDuplicate')?.trim() || 'flag',
            fields
          }, { connector, operation, entity });
          const existingRecords = workspace.readEntity(draft.id, entity.id);
          const preview = previewConnectorMapping(mappingSpec, rawRows, existingRecords, { entity });
          pendingMapping = {
            version: structureVersion(),
            mapping: mappingSpec,
            entity,
            sourceRows: rawRows,
            existingRecords,
            decisions: {},
            preview,
            state: {
              id: mappingSpec.id,
              connector: connectorName,
              operation: operationId,
              entity: entityId,
              matchSource: mappingSpec.matchOn.sourceField,
              matchTarget: mappingSpec.matchOn.targetField,
              onDuplicate: mappingSpec.onDuplicate,
              fields,
              sampleRowsText: JSON.stringify(rawRows, null, 2)
            }
          };
          mappingNotice = preview.ok ? 'Mapping preview passed validation.' : 'Preview found rows that need reconciliation.';
          return { status: 303, body: 'Mapping preview updated.', headers: { location: mappingPath } };
        }
        if (pendingMapping?.version !== structureVersion()) pendingMapping = null;
        if (!pendingMapping) return showMapping(409, 'Preview the mapping before reconciling rows.');
        const rowKey = form.get('rowKey');
        const actionType = form.get('action');
        const nextDecisions = { ...pendingMapping.decisions };
        if (actionType === 'override') {
          const overrideField = form.get('overrideField')?.trim();
          const overrideValue = form.get('overrideValue') ?? '';
          const existingOverrides = nextDecisions[rowKey]?.overrides ?? {};
          nextDecisions[rowKey] = {
            action: 'override',
            overrides: { ...existingOverrides, [overrideField]: overrideValue }
          };
        } else {
          nextDecisions[rowKey] = { action: actionType };
        }
        const preview = previewConnectorMapping(pendingMapping.mapping, pendingMapping.sourceRows, pendingMapping.existingRecords, {
          entity: pendingMapping.entity,
          decisions: nextDecisions
        });
        pendingMapping = { ...pendingMapping, decisions: nextDecisions, preview };
        mappingNotice = preview.ok ? 'All rows reconciled. Mapping is ready to publish.' : 'Updated row reconciliation.';
        return { status: 303, body: 'Reconciliation updated.', headers: { location: mappingPath } };
      } catch (error) {
        return showMapping(422, error.message);
      }
    }
    if (url.pathname === modelPath || url.pathname.startsWith(modelPath + '/')) {
      if (req.headers.origin !== url.origin) return showModel(403, 'Submit from the Studio page.');
      const sub = url.pathname.slice(modelPath.length);
      if (!['/connect', '/test', '/revoke', '/prepare', '/send', '/cancel'].includes(sub)) {
        return showModel(404, 'Studio model action not found.');
      }
      try {
        const form = await readStudioForm(req, false);
        if (form.get('revision') !== editorVersion()) {
          return showModel(409, 'The draft changed. Review the current workspace before continuing.');
        }
        if (sub === '/connect') {
          pendingModelCall = null;
          modelManager.connect({
            provider: form.get('provider'),
            baseUrl: form.get('baseUrl'),
            model: form.get('model'),
            apiKey: form.get('apiKey')
          });
          modelNotice = 'Model connection saved. Use Test connection before authoring.';
          return { status: 303, body: 'Model connection saved.', headers: { location: modelPath } };
        }
        if (sub === '/test') {
          const tested = await modelManager.testConnection();
          if (!tested.ok) return showModel(502, tested.message);
          modelNotice = 'Connection verified (' + tested.models.length + ' model(s) listed).';
          return { status: 303, body: 'Connection verified.', headers: { location: modelPath } };
        }
        if (sub === '/revoke') {
          pendingModelCall = null;
          modelManager.revoke();
          modelNotice = 'Model connection revoked and credential cleared.';
          return { status: 303, body: 'Connection revoked.', headers: { location: modelPath } };
        }
        if (sub === '/prepare') {
          const connection = modelManager.status();
          if (!connection.configured || connection.status === 'revoked') {
            return showModel(409, 'Connect a model endpoint before preparing a call.');
          }
          const goalInput = form.get('goal');
          const mode = form.get('mode') ?? 'create';
          const previous = workspace.current();
          if (!['create', 'edit'].includes(mode)) return showModel(422, 'Choose a valid blueprint context.');
          if (mode === 'edit' && !previous) return showModel(422, 'Create or open a draft before editing it with a model.');
          const isEdit = mode === 'edit';
          const request = createAuthoringRequest({
            goal: goalInput,
            existing: isEdit ? previous : undefined,
            registry: workspace.registry
          });
          pendingModelCall = { request, connection, isEdit, token: randomUUID(), version: structureVersion() };
          return { status: 303, body: 'Call prepared for review.', headers: { location: modelPath } };
        }
        if (pendingModelCall?.version !== structureVersion()) pendingModelCall = null;
        if (!pendingModelCall || form.get('token') !== pendingModelCall.token) {
          return showModel(409, 'This prepared model call is no longer current. Prepare a new request first.');
        }
        if (sub === '/cancel') {
          pendingModelCall = null;
          modelNotice = 'Prepared model call canceled. Nothing was sent.';
          return { status: 303, body: 'Canceled.', headers: { location: modelPath } };
        }
        if (modelPending) return showModel(409, 'A model request is already running.', undefined, pendingModelCall.request.goal);
        const call = pendingModelCall;
        pendingModelCall = null;
        const previous = workspace.current();
        modelPending = true;
        let result;
        try {
          result = await authorBlueprint({
            goal: call.request.goal,
            existing: call.isEdit ? previous : undefined,
            registry: workspace.registry,
            propose: reqPayload => modelManager.propose(reqPayload)
          });
        } finally {
          modelPending = false;
        }
        if (editorVersion() !== form.get('revision')) {
          return showModel(409, 'This draft changed while waiting for the model. Review the draft before applying.');
        }
        if (result.kind === 'unsupported') {
          return showModel(422, 'The connected model could not prepare a draft: ' + result.reason, undefined, call.request.goal);
        }
        const nextHead = call.isEdit && active ? savedDrafts.save(result.definition, { active }) : null;
        if (!call.isEdit) {
          starterFixtures = [];
          activeStarterId = null;
        }
        workspace.replace(result.definition, call.isEdit ? previous : undefined, call.isEdit ? starterFixtures : []);
        active = nextHead;
        structureChange = null;
        pendingImport = null;
        revision++;
        return { status: 303, body: 'Draft ready.', headers: { location: route } };
      } catch (error) {
        return showModel(error instanceof StaleStudioSaveError ? 409 : 422, error.message);
      }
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
            activeStarterId = null;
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
          activeStarterId = flow.starter?.id ?? null;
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
    if (url.pathname === builderValidatePath || url.pathname === builderSavePath) {
      if (req.headers.origin !== url.origin) {
        return jsonResponse(403, { ok: false, error: 'Submit from the Studio Visual Builder page.' });
      }
      let payload;
      try {
        payload = await readStudioJson(req);
      } catch (error) {
        return jsonResponse(error.status ?? 400, { ok: false, error: error.message });
      }
      const definition = payload?.definition;
      if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
        return jsonResponse(422, { ok: false, error: 'Provide a JSON blueprint definition object.' });
      }
      let validated;
      try {
        validated = validate(definition, workspace.registry);
      } catch (error) {
        return jsonResponse(422, { ok: false, error: error.message, path: error.path ?? null });
      }
      if (url.pathname === builderValidatePath) {
        return jsonResponse(200, {
          ok: true,
          id: validated.id,
          title: validated.title,
          fingerprint: fingerprint(validated)
        });
      }
      if (String(payload?.revision ?? '') !== editorVersion()) {
        return jsonResponse(409, {
          ok: false,
          error: 'This draft changed in another tab. Reload the Visual Builder before saving.'
        });
      }
      const previous = workspace.current();
      try {
        const sameApp = Boolean(previous && previous.id === validated.id);
        const fixtures = sameApp ? starterFixtures : [];
        const nextHead = active && savedDrafts ? savedDrafts.save(validated, { active }) : null;
        workspace.replace(validated, sameApp ? previous : undefined, fixtures);
        if (!sameApp) {
          starterFixtures = [];
          activeStarterId = null;
        }
        active = nextHead;
        structureChange = null;
        pendingImport = null;
        revision++;
        return jsonResponse(200, {
          ok: true,
          id: validated.id,
          title: validated.title,
          revision: editorVersion(),
          previewHref: server ? studioPreviewPath : previewPath
        });
      } catch (error) {
        return jsonResponse(422, { ok: false, error: error.message, path: error.path ?? null });
      }
    }
    let goal;
    if (req.headers.origin !== url.origin) return showError(403, 'Submit from the Studio page.');
    const storageActions = ['/save', '/save-copy', '/open-draft', '/restore-revision'];
    if (!['/draft', '/model-draft', '/edit', '/structure', '/import', '/repair', '/template', '/reset-preview', '/actor',
      ...(savedDrafts ? storageActions : [])].includes(action)) return screen(404, 'Studio action not found.');
    if (action === '/model-draft' && !model) return screen(404, 'No model provider is configured.');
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
        activeStarterId = null;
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
      if (form.get('revision') !== version) return showError(409,
        'This draft changed in another tab. Review the current draft before editing again.', recovery);
      const previous = workspace.current();
      if (action === '/actor') {
        const choices = demoChoices(previous);
        if (!choices.length) return screen(404, 'Open a draft with fictional accounts to choose a demo identity.');
        const cookie = demos.select(req, form.get('actor'), choices);
        if (!cookie) return screen(422, 'Choose a demo identity.');
        return { status: 303, body: 'Demo identity selected.', headers: { location: route, 'set-cookie': cookie } };
      }
      if (storageActions.includes(action)) {
        if (action === '/open-draft') {
          const entry = savedDrafts.open(form.get('draftId'));
          if (!entry) return screen(404, 'Saved draft not found.');
          workspace.replace(entry.definition);
          starterFixtures = [];
          activeStarterId = null;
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
          active = savedDrafts.save(previous, action === '/save' ? { active } : { name: form.get('name') });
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
      if (action === '/reset-preview') {
        if (!previous) return screen(404, 'Create or import a draft first.');
        const preset = form.get('preset');
        if (!['sample', 'blank'].includes(preset)) return screen(422, 'Choose sample or blank preview data.');
        let fixtures = [];
        if (preset === 'blank') fixtures = blankStarterFixtures(previous, workspace.registry);
        else if (activeStarterId) fixtures = (await loadStarter(activeStarterId, Date.now(), { preset: 'sample' }))?.fixtures ?? [];
        workspace.replace(previous, previous, fixtures);
        starterFixtures = fixtures;
        revision++;
        return { status: 303, body: 'Preview data updated.', headers: { location: route } };
      }
      let candidate;
      let fixtures = [];
      let nextStarterId = null;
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
        nextStarterId = activeStarterId;
      } else if (action === '/template') {
        const preset = form.get('preset') ?? 'sample';
        if (!['sample', 'blank'].includes(preset)) return screen(422, 'Choose sample or blank starter data.');
        const templateId = form.get('template');
        const starter = await loadStarter(templateId, Date.now(), { preset });
        if (!starter) return screen(422, 'Choose a template from the gallery.');
        ({ definition: candidate, fixtures } = starter);
        nextStarterId = templateId;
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
      activeStarterId = nextStarterId;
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
