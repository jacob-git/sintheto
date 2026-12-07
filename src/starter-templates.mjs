import { readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appPages, walkBlocks } from './application.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';

const resetBehavior = 'Sample data stays in memory for this preview session. Resetting preview data or reloading the starter restores the selected preset; blueprint exports never include records.';

const entries = [
  {
    id: 'purchase-approvals',
    name: 'Purchase approvals',
    kind: 'workflow',
    version: '1.1.0',
    showcase: true,
    audience: 'Procurement leads and department budget owners',
    job: 'Route purchase requests by cost threshold, track review deadlines, and keep a traceable decision register.',
    detail: 'Route purchase requests by amount and track decisions in a live register.',
    file: '../apps/northline.json',
    fixtures: '../examples/northline-fixtures.json',
    connectors: [],
    setupFields: ['Department choices', 'Escalation threshold ($5,000)', 'Review deadline hours (48h)', 'Approved spend currency'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added 48-hour review deadlines on pending states without changing existing fields.', migration: 'No record migration required; older records without dueAt show No deadline recorded.' },
      { version: '1.0.0', summary: 'Initial split intake, priority review queue, compact decisions, and purchase register.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'service-desk',
    name: 'Service desk',
    kind: 'workflow',
    version: '1.1.0',
    showcase: true,
    audience: 'Internal IT, workplace, and operations coordinators',
    job: 'Intake internal requests, assign coordinators, flag overdue tickets, and record resolution history.',
    detail: 'Collect internal requests, assign work, and track it to resolution.',
    file: '../examples/templates/service-desk.json',
    fixtures: '../examples/templates/service-desk-fixtures.json',
    connectors: [],
    setupFields: ['Service coordinators', 'Request categories', 'Priority levels', 'Deadline and escalation hours (48h / +12h)'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added coordinator assignment handoffs, work history, and 48-hour deadlines with 12-hour escalation flags.', migration: 'No record migration required; existing tickets retain their current status and show No deadline recorded if undated.' },
      { version: '1.0.0', summary: 'Initial service intake, triage queue, and request register.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'customer-onboarding',
    name: 'Customer Onboarding',
    kind: 'workflow',
    version: '1.0.0',
    showcase: true,
    audience: 'Implementation managers and customer success leads',
    job: 'Coordinate customer rollouts from kickoff through launch review and recorded handoff.',
    detail: 'Track implementation, clear launch blockers, and hand off to Customer Success.',
    file: '../examples/templates/customer-onboarding.json',
    fixtures: '../examples/templates/customer-onboarding-fixtures.json',
    connectors: [],
    setupFields: ['Customer accounts', 'Implementation leads', 'Setup tracks', 'Launch checklist milestones'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.0.0', summary: 'Initial rollout workflow with account and lead references, blocker tracking, and launch confirmation.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'hospital-facilities',
    name: 'Hospital Facilities Desk',
    kind: 'workflow',
    version: '1.0.0',
    showcase: true,
    audience: 'Facilities coordinators and equipment operations teams',
    job: 'Track equipment availability alongside active fault repairs and return-to-service checks.',
    detail: 'Keep the equipment board in sync with fault reports, repairs, and releases.',
    file: '../apps/hospital-facilities.json',
    fixtures: '../examples/templates/hospital-facilities-fixtures.json',
    connectors: [],
    setupFields: ['Equipment inventory', 'Assigned units and storage locations', 'Facilities priority choices', 'Release review confirmation'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.0.0', summary: 'Initial equipment readiness board linked exclusively to repair work orders and release review.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'asset-register',
    name: 'Asset register',
    kind: 'data',
    version: '1.1.0',
    showcase: false,
    audience: 'Operations, warehouse, and field equipment managers',
    job: 'Catalog equipment by site and owner while tracking maintenance repairs and derived readiness.',
    detail: 'Locate equipment by site or owner, flag maintenance issues, and track repairs back to service.',
    file: '../examples/templates/asset-register.json',
    fixtures: '../examples/templates/asset-register-fixtures.json',
    connectors: [],
    setupFields: ['Operating locations', 'Asset owner teams', 'Asset tags and equipment records', 'Maintenance issue types'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Replaced manual availability flag with an owners directory and exclusive maintenance workflow driving readiness.', migration: 'Replace free-text asset owner values with owner record IDs before migrating existing 1.0.0 datasets.' },
      { version: '1.0.0', summary: 'Initial searchable equipment register and operating locations.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'church-ministry',
    name: 'Church Ministry Hub',
    kind: 'data',
    version: '1.1.0',
    showcase: false,
    audience: 'Ministry coordinators and volunteer team leads',
    job: 'Schedule services, copy recurring rosters without duplicate assignments, and publish a mobile volunteer view.',
    detail: 'Plan or copy services, fill open serving slots, and give volunteers a quick assignment view.',
    file: '../examples/templates/church-ministry.json',
    fixtures: '../examples/templates/church-ministry-fixtures.json',
    connectors: [],
    setupFields: ['Services and local times', 'Volunteer display names and teams', 'Serving roles and arrival stations'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added service slot copying from an earlier week with optional volunteer carry-over.', migration: 'No record migration required; compatible with all 1.0.0 schedules and slots.' },
      { version: '1.0.0', summary: 'Initial service roster, duplicate-slot protection, and read-only phone assignment view.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'admin-operations',
    name: 'Admin Operations Desk',
    kind: 'workflow',
    version: '1.0.0',
    showcase: false,
    audience: 'Workspace administrators testing role-separated request reviews',
    job: 'Enforce requester and reviewer boundaries on operational requests and prevent self-approval.',
    detail: 'Submit a request, switch demo roles, and verify that even a reviewer cannot approve their own request.',
    file: '../examples/templates/admin-operations.json',
    fixtures: '../examples/templates/admin-operations-fixtures.json',
    connectors: [],
    setupFields: ['Read and write roles', 'Submitter and reviewer roles', 'Request categories'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.0.0', summary: 'Initial role-protected workflow with fictional Studio actor switching.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'resource-hub',
    name: 'Team resource hub',
    kind: 'content',
    version: '1.1.0',
    showcase: false,
    audience: 'New hires, team leads, and operations documentation owners',
    job: 'Publish searchable policies, guide first-week onboarding tasks, and organize team reference pages.',
    detail: 'Search team policies and guides, complete onboarding tasks, and organize handbook pages.',
    file: '../examples/templates/resource-hub.json',
    fixtures: '../examples/templates/resource-hub-fixtures.json',
    connectors: [],
    setupFields: ['Policies and guides index', 'Onboarding checklist tasks', 'First-week and working agreements copy'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added searchable policies/guides index, editable onboarding checklist, and Edit & organize guidance.', migration: 'No record migration required; 1.0.0 sites only had static narrative pages.' },
      { version: '1.0.0', summary: 'Initial three-page editorial handbook.', migration: 'Baseline starter schema.' }
    ]
  }
];

export const showcaseStarters = new Map([
  ['northline', 'purchase-approvals'],
  ['hospital-facilities', 'hospital-facilities'],
  ['service-desk', 'service-desk'],
  ['customer-onboarding', 'customer-onboarding']
]);
export const sampleRemixStarter = id => showcaseStarters.get(id);

const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const starterFiles = entries.map(entry => fileURLToPath(new URL(entry.file, import.meta.url)));
const defaultRegistry = createBuiltinRegistry();

function starterCapabilities(definition, registry = defaultRegistry) {
  const types = new Set();
  for (const page of appPages(definition)) {
    for (const { block } of walkBlocks(page.blocks, registry)) types.add(block.type);
  }
  return [...types].sort();
}

export function blankStarterFixtures(definition, registry = defaultRegistry) {
  const fixtures = (definition.entities ?? []).map(entity => ({ scope: 'entity', collection: entity.id, rows: [] }));
  for (const page of appPages(definition)) {
    for (const { block } of walkBlocks(page.blocks, registry)) {
      if (block.type === 'workflow') fixtures.push({ scope: 'workflow', collection: block.id, rows: [] });
    }
  }
  return fixtures;
}

export async function isShippedStarterFile(filePath) {
  try {
    const resolved = await realpath(resolve(filePath));
    const shipped = await Promise.all(starterFiles.map(path => realpath(path).catch(() => null)));
    return shipped.includes(resolved);
  } catch {
    return false;
  }
}

export async function starterAppIds() {
  const definitions = await Promise.all(entries.map(entry => readJson(entry.file)));
  return definitions.map(definition => definition.id);
}

export async function loadStarterBlueprint(id) {
  const entry = entries.find(template => template.id === id);
  return entry ? readJson(entry.file) : null;
}

function formatManifest(entry, definition, registry) {
  const pages = appPages(definition).filter(page => !page.recordSource).map(page => page.title);
  return Object.freeze({
    id: entry.id,
    appId: definition.id,
    name: entry.name,
    title: definition.title,
    kind: entry.kind,
    version: entry.version,
    showcase: entry.showcase,
    audience: entry.audience,
    job: entry.job,
    detail: entry.detail,
    capabilities: Object.freeze(starterCapabilities(definition, registry)),
    connectors: Object.freeze([...entry.connectors]),
    setupFields: Object.freeze([...entry.setupFields]),
    fixturePresets: Object.freeze([...entry.fixturePresets]),
    resetBehavior: entry.resetBehavior,
    upgradeNotes: Object.freeze(entry.upgradeNotes.map(note => Object.freeze({ ...note }))),
    pages: Object.freeze(pages)
  });
}

export async function loadStarterManifest(id, registry = defaultRegistry) {
  const entry = entries.find(template => template.id === id);
  if (!entry) return null;
  const definition = await readJson(entry.file);
  return formatManifest(entry, definition, registry);
}

export function loadStarterCatalog(registry = defaultRegistry) {
  return Promise.all(entries.map(async entry => formatManifest(entry, await readJson(entry.file), registry)));
}

export function loadStarterCards() {
  return Promise.all(entries.map(async entry => {
    const definition = await readJson(entry.file);
    const pages = appPages(definition).filter(page => !page.recordSource);
    const home = pages.find(page => page.id === 'home');
    const lead = home?.blocks.find(block => ['operations-overview', 'content-page', 'workflow'].includes(block.type));
    return {
      id: entry.id,
      appId: definition.id,
      name: entry.name,
      kind: entry.kind,
      version: entry.version,
      showcase: entry.showcase,
      audience: entry.audience,
      job: entry.job,
      detail: entry.detail,
      fixturePresets: entry.fixturePresets,
      title: lead?.heading ?? definition.title,
      pages: pages.slice(0, 3).map(page => page.title)
    };
  }));
}

export async function loadStarter(id, now = Date.now(), { preset = 'sample' } = {}) {
  if (!['sample', 'blank'].includes(preset)) throw new Error('Starter preset must be sample or blank.');
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  const definition = await readJson(match.file);
  if (preset === 'blank') return { definition, fixtures: blankStarterFixtures(definition) };
  const sample = match.fixtures ? await readJson(match.fixtures) : [];
  const fixtures = id === 'purchase-approvals' ? [{ scope: 'workflow', collection: 'spend', rows: sample }] : sample;
  // The fictional relative deadlines start when the starter opens. Real records never use this fixture field.
  const dated = fixtures.map(fixture => fixture.scope !== 'workflow' ? fixture : {
    ...fixture,
    rows: fixture.rows.map(({ dueInHours, ...row }) =>
      Number.isInteger(dueInHours) ? { ...row, dueAt: now + dueInHours * 60 * 60 * 1000 } : row)
  });
  return { definition, fixtures: dated };
}
