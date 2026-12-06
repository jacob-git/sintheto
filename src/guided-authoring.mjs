import { loadStarter } from './starter-templates.mjs';
import { validate } from './definition.mjs';
import { text } from './validation.mjs';
import { esc } from './render.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';
import { tokenCss } from './theme.mjs';
import { studioPath } from './application.mjs';

export const guidePath = studioPath + '/guide';
export const guidedMaintenanceId = 'guided-maintenance';
const roleLabels = new Map([['maintenance-supervisor', 'Maintenance supervisors'],
  ['maintenance-technician', 'Maintenance technicians']]);
const entries = [...roleLabels].map(([id, label]) => Object.freeze({ id: 'demo-' + id, label: 'Demo · ' + label,
  roles: Object.freeze([id]) }));
export const guidedActors = Object.freeze([
  Object.freeze({ id: 'demo-fault-reporter', label: 'Demo · Building staff', roles: Object.freeze(['fault-reporter']) }),
  ...entries
]);

export function recognizeGuidedGoal(goal) {
  text(goal, 'Describe the app', 1000);
  const value = goal.trim();
  if (/\b(?:maintenance|facilities|work orders?|equipment repairs?)\b/i.test(value) &&
      /\b(?:buildings?|sites?|campus|locations?)\b/i.test(value) &&
      !/\b(?:payments?|email|sms|live integrations?|medical records?)\b/i.test(value)) return value;
  throw new Error('The local guide supports a multi-building maintenance desk. For other goals, choose a starter or use your own AI chat.');
}

export async function buildGuidedMaintenance(role, registry) {
  if (!roleLabels.has(role)) throw new Error('Choose who can review repairs and record a return to service.');
  const { definition, fixtures } = await loadStarter('hospital-facilities');
  definition.id = guidedMaintenanceId;
  definition.title = 'Multi-building Maintenance Desk';
  definition.pages = definition.pages.filter(page => page.id !== 'inventory');
  definition.access = { readRoles: ['fault-reporter', role], writeRoles: ['fault-reporter', role] };
  const home = definition.pages[0];
  home.title = 'Maintenance overview';
  const [overview, steps] = home.blocks;
  overview.eyebrow = 'FACILITIES OPERATIONS · MULTI-BUILDING';
  overview.body = 'Find equipment by building. Report faults and track repairs without using a separate status flag.';
  steps.sections[1].body = 'The selected maintenance role moves faults through triage, repair, and release review.';
  steps.sections[2].body = roleLabels.get(role) + ' may record a return to service for someone else’s report. ' +
    'This demo records work orders; it does not inspect or certify equipment.';
  definition.entities[0].fields.push({ id: 'building', label: 'Building', type: 'text', required: true });
  const board = definition.pages.find(page => page.id === 'equipment')?.blocks.find(block => block.id === 'availability-board');
  const workflow = definition.pages.find(page => page.id === 'queue')?.blocks.find(block => block.id === 'repairs');
  if (!board || !workflow) throw new Error('The Facilities starter is missing its equipment board or repair workflow.');
  for (const key of ['columns', 'search', 'filters', 'sort']) board[key].push('building');
  workflow.access = { submitRoles: ['fault-reporter'], reviewRoles: [role] };
  for (const fixture of fixtures) {
    if (fixture.scope === 'entity') {
      for (const row of fixture.rows) row.values.building = row.values.unit.startsWith('South') ? 'South Building' : 'North Building';
    } else {
      for (const row of fixture.rows) row.createdBy = 'demo-fault-reporter';
    }
  }
  return { definition: validate(definition, registry), fixtures, role };
}

const css = `
:root{color-scheme:light;${tokenCss(lightPalette)}}
*{box-sizing:border-box}body{margin:0;background:var(--sin-canvas);color:var(--sin-text);font:1rem/1.55 ${uiFont}}
header{background:var(--sin-surface);border-bottom:1px solid var(--sin-border)}
.wrap,main{width:min(52rem,100% - 2rem);margin-inline:auto}
.wrap{min-height:4rem;display:flex;align-items:center}.wrap a{display:inline-flex;align-items:center;gap:.55rem}
.wrap svg{width:2rem}main{padding-block:2.5rem}
h1{font-size:clamp(2rem,6vw,3.6rem);letter-spacing:-.05em;line-height:1.12;margin:0}
h2{line-height:1.2}.card{background:var(--sin-surface);border:1px solid var(--sin-border);border-radius:1rem;padding:clamp(.9rem,3vw,1.6rem);margin:1rem 0}
textarea,select,button{font:inherit;border-radius:.55rem;padding:.55rem .75rem}
textarea,select{display:block;width:100%;border:1px solid var(--sin-input-border);margin:.35rem 0 .9rem}
button{background:var(--sin-accent);color:white;border:1px solid var(--sin-accent);font-weight:700;cursor:pointer}
a{color:var(--sin-accent-text);font-weight:650}:focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
dl{display:grid;grid-template-columns:minmax(5rem,.3fr) minmax(0,1fr);gap:.6rem}dt{font-weight:700}dd{margin:0;overflow-wrap:anywhere}
.alert{border-left:3px solid var(--sin-accent);padding:.5rem .8rem}p{max-width:65ch}
`;
export function guidedPage({ revision, state, report, warning, hasDraft }) {
  const hidden = (name, value) => '<input type="hidden" name="' + name + '" value="' + esc(value) + '">';
  const form = (action, body) => '<form method="post" action="' + guidePath + '">' + hidden('revision', revision) +
    hidden('command', action) + (state ? hidden('token', state.token) : '') + body + '</form>';
  const proposal = state?.proposal;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Guided creation | Sintheto Studio</title><style>' + css + '</style></head><body><header><div class="wrap"><a href="' +
    studioPath + '">' + sinthetoMark + 'Back to Studio</a></div></header><main><h1>Guided creation</h1>' +
    '<p>Describe a multi-building maintenance desk. This local guide does not call a model or send your goal anywhere.</p>' +
    (warning ? '<p role="alert" class="alert">' + esc(warning) + '</p>' : '') +
    '<section class="card"><h2>1. Describe your goal</h2>' + form('goal',
      '<label for="guide-goal">What should the app do?</label><textarea id="guide-goal" name="goal" rows="3" required ' +
      'maxlength="1000" placeholder="Track repairs for equipment across several buildings">' + esc(state?.goal ?? '') +
      '</textarea><button type="submit">Continue</button>') + '</section>' +
    (state ? '<section class="card"><h2>2. Decide who can complete repairs</h2>' + form('role',
      '<label for="release-role">Who can review repairs and record a return to service?</label><select id="release-role" name="role" required>' +
      '<option value="">Choose one role</option>' + [...roleLabels].map(([id, name]) => '<option value="' + id + '"' +
        (proposal?.role === id ? ' selected' : '') + '>' + esc(name) + '</option>').join('') +
      '</select><p>Building staff report faults. The selected role handles repair transitions, including return to service, ' +
      'and cannot review a report they submitted.</p><button type="submit">Review app plan</button>') + '</section>' : '') +
    (proposal ? '<section class="card"><h2>3. Review your app plan</h2><dl><dt>Pages</dt><dd>' +
      esc(proposal.definition.pages.map(page => page.title).join(', ')) + '</dd><dt>Records</dt><dd>Equipment by building and linked repair orders.</dd>' +
      '<dt>Roles</dt><dd>Building staff submit faults. ' + esc(roleLabels.get(proposal.role)) + ' handle repair decisions.</dd>' +
      '<dt>Workflow</dt><dd>Reported → Triaged → In repair → Awaiting release review → Returned to service.</dd></dl>' +
      '<h3>Capability check</h3><p>The draft passed validation with the Studio runtime.</p>' +
      (report ? report.issues.length ? '<ul>' + report.issues.map(({ label, reason }) =>
        '<li><strong>' + esc(label) + ':</strong> ' + esc(reason) + '</li>').join('') +
        '</ul><p>You can still open an isolated preview. Resolve these issues on the target before release.</p>' :
        '<p>No mismatches found in the supplied target catalog. Live sign-in and permissions still need verification.</p>' :
        '<p>No release target supplied. Validate against the intended host before release.</p>') +
      (hasDraft ? '<p>Opening this plan replaces the editor. Export any unsaved work first; named drafts are kept.</p>' : '') +
      form('open', '<button type="submit">Open validated draft</button>') + '</section>' : '') +
    '<p><a href="' + studioPath + '#starter-title">Browse all starters</a> · <a href="' + studioPath +
    '/handoff">Use your own AI chat</a></p></main></body></html>';
}
