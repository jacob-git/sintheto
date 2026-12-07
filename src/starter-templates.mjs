import { readFile } from 'node:fs/promises';
import { appPages, walkBlocks } from './application.mjs';

const entries = [
  { id: 'purchase-approvals', name: 'Purchase approvals', kind: 'workflow',
    detail: 'Route purchase requests by amount and track decisions in a live register.',
    file: '../apps/northline.json', fixtures: '../examples/northline-fixtures.json' },
  { id: 'service-desk', name: 'Service desk', kind: 'workflow',
    detail: 'Collect internal requests, assign work, and track it to resolution.',
    file: '../examples/templates/service-desk.json', fixtures: '../examples/templates/service-desk-fixtures.json' },
  { id: 'customer-onboarding', name: 'Customer Onboarding', kind: 'workflow',
    detail: 'Track implementation, clear launch blockers, and hand off to Customer Success.',
    file: '../examples/templates/customer-onboarding.json', fixtures: '../examples/templates/customer-onboarding-fixtures.json' },
  { id: 'asset-register', name: 'Asset register', kind: 'data',
    detail: 'Find equipment by tag, put it on repair hold, and track its return to dispatch.',
    file: '../examples/templates/asset-register.json', fixtures: '../examples/templates/asset-register-fixtures.json' },
  { id: 'church-ministry', name: 'Church Ministry Hub', kind: 'data',
    detail: 'Copy a service roster, find uncovered roles, and give volunteers clear arrival instructions.',
    file: '../examples/templates/church-ministry.json', fixtures: '../examples/templates/church-ministry-fixtures.json' },
  { id: 'hospital-facilities', name: 'Hospital Facilities Desk', kind: 'workflow',
    detail: 'Keep the equipment board in sync with fault reports, repairs, and releases.',
    file: '../apps/hospital-facilities.json', fixtures: '../examples/templates/hospital-facilities-fixtures.json' },
  { id: 'admin-operations', name: 'Admin Operations Desk', kind: 'workflow',
    detail: 'Submit a request, switch demo roles, and verify that even a reviewer cannot approve their own request.',
    file: '../examples/templates/admin-operations.json', fixtures: '../examples/templates/admin-operations-fixtures.json' },
  { id: 'resource-hub', name: 'Team resource hub', kind: 'content',
    detail: 'Find onboarding tasks, access policies, and team working agreements from one searchable guide.',
    file: '../examples/templates/resource-hub.json' }
];

// Starter releases are independent of the blueprint schema version.
const releases = {
  'purchase-approvals': ['1.2.0', 'Purchasing teams', 'Set the amount that routes a request to escalated review.', 'Spanish is now available from intake through the purchase register. Dashboard metrics still open the matching records, and workflow data and rules are unchanged.'],
  'service-desk': ['1.0.0', 'Internal support teams', 'Replace sample owners with your team and review assignment and deadline rules.', 'Includes typed ownership, reassignment, due dates, and a complete ticket history.'],
  'customer-onboarding': ['1.0.0', 'Implementation and customer success teams', 'Replace the sample accounts and confirm which launch milestones your team owns.', 'Includes launch blockers, rollout records, and approval and handoff steps.'],
  'asset-register': ['1.0.0', 'Equipment and dispatch teams', 'Replace equipment tags, locations, and teams, then review who verifies repairs.', 'Includes a repair hold, verification history, and independent dispatch eligibility.'],
  'church-ministry': ['1.0.0', 'Service coordinators and volunteers', 'Enter your own service times, serving roles, and meeting locations.', 'Includes reusable serving slots, coverage filters, and a phone-friendly arrival view.'],
  'hospital-facilities': ['1.1.0', 'Facilities and maintenance teams', 'Replace the fictional equipment inventory, locations, and dispatch readiness rules.', 'Each repair metric now opens the matching work orders. The equipment availability and return workflow are unchanged.'],
  'admin-operations': ['1.0.0', 'Internal operations and approval teams', 'Map real requester and reviewer roles before deploying. The demo actors are fictional.', 'Includes role boundaries and shows why a reviewer cannot approve their own request.'],
  'resource-hub': ['1.0.0', 'Team leads and onboarding owners', 'Replace the access policy, working agreements, and first-week checklist.', 'Includes a same-app search index for policies and onboarding.']
};

export const showcaseStarters = new Map([
  ['northline', 'purchase-approvals'],
  ['hospital-facilities', 'hospital-facilities'],
  ['service-desk', 'service-desk'],
  ['customer-onboarding', 'customer-onboarding']
]);
export const sampleRemixStarter = id => showcaseStarters.get(id);

const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

export async function loadStarterBlueprint(id) {
  const entry = entries.find(template => template.id === id);
  return entry ? readJson(entry.file) : null;
}

function starterScreenTitles(definition, limit = 3) {
  return appPages(definition).filter(page => !page.recordSource).slice(0, limit).map(page => page.title);
}

export function featuredStarterCard(app) {
  const id = showcaseStarters.get(app.id);
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  return { id, audience: releases[id][1], detail: match.detail, pages: starterScreenTitles(app) };
}

export function loadStarterCards() {
  return Promise.all(entries.map(async ({ id, name, kind, detail, file }) => {
    const definition = await readJson(file);
    const home = appPages(definition).find(page => page.id === 'home');
    const lead = home?.blocks.find(block => ['operations-overview', 'content-page', 'workflow'].includes(block.type));
    return { id, name, kind, detail, title: lead?.heading ?? definition.title, audience: releases[id][1],
      featured: showcaseStarters.get(definition.id) === id, pages: starterScreenTitles(definition) };
  }));
}

export async function loadStarterDelivery(id, registry, now = Date.now()) {
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  const starter = await loadStarter(id, now);
  const blocks = appPages(starter.definition).flatMap(page =>
    Array.from(walkBlocks(page.blocks, registry), ({ block }) => block));
  const [version, audience, setup, notes] = releases[id];
  return { ...starter, name: match.name, detail: match.detail, audience, setup, notes, version,
    capabilities: [...new Set(blocks.map(block => block.type))].sort(),
    connectors: [...new Set(blocks.filter(block => block.type === 'connector-table')
      .map(block => block.connector + ' / ' + block.operation))].sort() };
}

export async function loadStarter(id, now = Date.now()) {
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  const [definition, sample] = await Promise.all([readJson(match.file), match.fixtures ? readJson(match.fixtures) : []]);
  const fixtures = id === 'purchase-approvals' ? [{ scope: 'workflow', collection: 'spend', rows: sample }] : sample;
  // The fictional relative deadlines start when the starter opens. Real records never use this fixture field.
  const workflows = new Map(appPages(definition).flatMap(page => page.blocks)
    .filter(block => block.type === 'workflow').map(block => [block.id, block]));
  const hour = 60 * 60 * 1000;
  const dated = fixtures.map(fixture => fixture.scope !== 'workflow' ? fixture : {
    ...fixture,
    rows: fixture.rows.map(({ dueInHours, ...row }) => {
      if (!Number.isInteger(dueInHours)) return row;
      const dueAt = now + dueInHours * hour;
      const hours = workflows.get(fixture.collection)?.deadline?.hours;
      // For a relative pending example, move its solitary submission with its deadline.
      // Never rewrite a fixture with a recorded decision or timing history.
      const history = hours && row.history?.length === 1 && row.history[0].kind === 'submitted' ?
        [{ ...row.history[0], at: new Date(dueAt - hours * hour).toISOString() }] : row.history;
      return { ...row, dueAt, ...(history ? { history } : {}) };
    })
  });
  return { definition, fixtures: dated };
}
