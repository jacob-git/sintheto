import { readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appPages } from './application.mjs';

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
    detail: 'Locate equipment by site or owner, flag maintenance issues, and track repairs back to service.',
    file: '../examples/templates/asset-register.json', fixtures: '../examples/templates/asset-register-fixtures.json' },
  { id: 'church-ministry', name: 'Church Ministry Hub', kind: 'data',
    detail: 'Plan or copy services, fill open serving slots, and give volunteers a quick assignment view.',
    file: '../examples/templates/church-ministry.json', fixtures: '../examples/templates/church-ministry-fixtures.json' },
  { id: 'hospital-facilities', name: 'Hospital Facilities Desk', kind: 'workflow',
    detail: 'Keep the equipment board in sync with fault reports, repairs, and releases.',
    file: '../apps/hospital-facilities.json', fixtures: '../examples/templates/hospital-facilities-fixtures.json' },
  { id: 'admin-operations', name: 'Admin Operations Desk', kind: 'workflow',
    detail: 'Submit a request, switch demo roles, and verify that even a reviewer cannot approve their own request.',
    file: '../examples/templates/admin-operations.json', fixtures: '../examples/templates/admin-operations-fixtures.json' },
  { id: 'resource-hub', name: 'Team resource hub', kind: 'content',
    detail: 'Search team policies and guides, complete onboarding tasks, and organize handbook pages.',
    file: '../examples/templates/resource-hub.json', fixtures: '../examples/templates/resource-hub-fixtures.json' }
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

export function loadStarterCards() {
  return Promise.all(entries.map(async ({ id, name, kind, detail, file }) => {
    const definition = await readJson(file);
    const pages = appPages(definition).filter(page => !page.recordSource);
    const home = pages.find(page => page.id === 'home');
    const lead = home?.blocks.find(block => ['operations-overview', 'content-page', 'workflow'].includes(block.type));
    return { id, name, kind, detail, title: lead?.heading ?? definition.title,
      pages: pages.slice(0, 3).map(page => page.title) };
  }));
}

export async function loadStarter(id, now = Date.now()) {
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  const [definition, sample] = await Promise.all([readJson(match.file), match.fixtures ? readJson(match.fixtures) : []]);
  const fixtures = id === 'purchase-approvals' ? [{ scope: 'workflow', collection: 'spend', rows: sample }] : sample;
  // The fictional relative deadlines start when the starter opens. Real records never use this fixture field.
  const dated = fixtures.map(fixture => fixture.scope !== 'workflow' ? fixture : {
    ...fixture,
    rows: fixture.rows.map(({ dueInHours, ...row }) =>
      Number.isInteger(dueInHours) ? { ...row, dueAt: now + dueInHours * 60 * 60 * 1000 } : row)
  });
  return { definition, fixtures: dated };
}
